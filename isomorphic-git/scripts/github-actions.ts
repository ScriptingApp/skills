/**
 * github-actions.ts — read-only GitHub Actions status for the repository's origin remote.
 *
 * Commands: actions op=list | run | logs | wait
 * Never writes to the repository, never prints credentials.
 */
declare const fetch: any
declare const Buffer: any
declare const require: any

export interface ActionsOptions {
  op?: string
  runId?: number
  limit?: number
  ref?: string
  timeoutMs?: number
  maxTransferBytes?: number
  token?: string
  onWait?: (summary: any) => void
}

const DEFAULT_LIMIT = 5
const MAX_LIMIT = 20
const DEFAULT_LOG_BYTES = 16 * 1024 * 1024
const MAX_FINDINGS = 40
const MAX_FINDING_CHARS = 300
const MAX_WAIT_MS = 15 * 60 * 1000

function fail(code: string, message: string): never {
  const e: any = new Error(message)
  e.code = code
  throw e
}

/** Parse owner/repo from an HTTPS or SSH GitHub remote URL. */
export function parseGitHubRemote(url: string): { owner: string; repo: string } {
  const text = String(url || '').trim()
  if (!text) fail('ACTIONS_NO_REMOTE', 'Repository has no origin remote URL')
  const ssh = text.match(/^git@github\.com:([^/]+)\/(.+?)(?:\.git)?$/i)
  const https = text.match(/^https?:\/\/(?:[^@/]+@)?github\.com\/([^/]+)\/(.+?)(?:\.git)?\/?$/i)
  const match = ssh || https
  if (!match) fail('ACTIONS_UNSUPPORTED_HOST', 'actions only supports GitHub remotes; got ' + text.replace(/\/\/[^@/]+@/, '//[redacted]@'))
  const owner = match[1]
  const repo = match[2].replace(/\.git$/i, '')
  if (!owner || !repo) fail('ACTIONS_UNSUPPORTED_HOST', 'Could not parse GitHub owner/repo from remote URL')
  return { owner, repo }
}

function sanitizeError(text: string): string {
  return String(text || '').replace(/(https?:\/\/)[^/@\s]+@/gi, '$1[redacted]@').slice(0, MAX_FINDING_CHARS)
}

/** Read-only GitHub REST client. Token is optional (public repositories work anonymously). */
function createClient(token?: string) {
  const base = 'https://api.github.com'
  async function call(path: string) {
    const headers: any = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'scripting-agent-git-skill'
    }
    if (token) headers.Authorization = 'Bearer ' + token
    const response = await fetch(base + path, { headers })
    const text = await response.text()
    let body: any = null
    try { body = text ? JSON.parse(text) : null } catch { body = null }
    if (!response.ok) {
      const message = (body && (body.message || body.error)) || ('HTTP ' + response.status)
      const hint = response.status === 404 ? ' (repository not found, private without a token, or Actions disabled)' :
        response.status === 403 ? ' (rate limited or token lacks actions:read)' : ''
      fail('ACTIONS_HTTP_' + response.status, sanitizeError(String(message) + hint))
    }
    return { body, headers: response.headers, raw: text }
  }
  return { call }
}

function summarizeRun(run: any) {
  return {
    id: run.id,
    name: run.name,
    workflow: run.path,
    event: run.event,
    branch: run.head_branch,
    head: run.head_sha ? String(run.head_sha).slice(0, 8) : null,
    status: run.status,
    conclusion: run.conclusion,
    attempt: run.run_attempt,
    createdAt: run.created_at,
    updatedAt: run.updated_at,
    url: run.html_url
  }
}

async function listRuns(client: any, owner: string, repo: string, limit: number, ref?: string) {
  const params = new URLSearchParams()
  params.set('per_page', String(limit))
  if (ref) params.set('branch', ref)
  const { body } = await client.call(`/repos/${owner}/${repo}/actions/runs?${params.toString()}`)
  const runs = Array.isArray(body?.workflow_runs) ? body.workflow_runs : []
  return runs.map(summarizeRun)
}

async function getRun(client: any, owner: string, repo: string, runId: number) {
  const { body: run } = await client.call(`/repos/${owner}/${repo}/actions/runs/${runId}`)
  const { body: jobsBody } = await client.call(`/repos/${owner}/${repo}/actions/runs/${runId}/jobs?per_page=100`)
  const jobs = (Array.isArray(jobsBody?.jobs) ? jobsBody.jobs : []).map((job: any) => ({
    name: job.name,
    status: job.status,
    conclusion: job.conclusion,
    startedAt: job.started_at,
    completedAt: job.completed_at,
    url: job.html_url,
    steps: (Array.isArray(job.steps) ? job.steps : []).map((step: any) => ({
      number: step.number,
      name: step.name,
      status: step.status,
      conclusion: step.conclusion
    }))
  }))
  const failedSteps: any[] = []
  for (const job of jobs) {
    for (const step of job.steps) {
      if (step.conclusion && !['success', 'skipped', 'neutral'].includes(step.conclusion)) {
        failedSteps.push({ job: job.name, number: step.number, name: step.name, conclusion: step.conclusion })
      }
    }
  }
  return { run: summarizeRun(run), jobs, failedSteps }
}

/** Minimal ZIP reader (central directory + raw inflate). GitHub log archives use data descriptors. */
function extractZipTexts(bytes: Uint8Array): { name: string; text: string }[] {
  const zlib = require('zlib')
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let eocd = -1
  const floor = Math.max(0, bytes.length - 65558)
  for (let i = bytes.length - 22; i >= floor; i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break }
  }
  if (eocd < 0) fail('ACTIONS_LOG_INVALID', 'Log archive has no ZIP end-of-central-directory record')
  const count = dv.getUint16(eocd + 10, true)
  let pointer = dv.getUint32(eocd + 16, true)
  const entries: { name: string; text: string }[] = []
  for (let i = 0; i < count; i++) {
    if (pointer + 46 > bytes.length || dv.getUint32(pointer, true) !== 0x02014b50) break
    const method = dv.getUint16(pointer + 10, true)
    const compressedSize = dv.getUint32(pointer + 20, true)
    const nameLength = dv.getUint16(pointer + 28, true)
    const extraLength = dv.getUint16(pointer + 30, true)
    const commentLength = dv.getUint16(pointer + 32, true)
    const localOffset = dv.getUint32(pointer + 42, true)
    const name = new TextDecoder().decode(bytes.subarray(pointer + 46, pointer + 46 + nameLength))
    if (localOffset + 30 <= bytes.length) {
      const localNameLength = dv.getUint16(localOffset + 26, true)
      const localExtraLength = dv.getUint16(localOffset + 28, true)
      const start = localOffset + 30 + localNameLength + localExtraLength
      const raw = bytes.subarray(start, Math.min(start + compressedSize, bytes.length))
      let text = ''
      try {
        text = (method === 8 ? zlib.inflateRawSync(Buffer.from(raw)) : Buffer.from(raw)).toString('utf8')
      } catch { text = '' }
      entries.push({ name, text })
    }
    pointer += 46 + nameLength + extraLength + commentLength
  }
  return entries
}

function collectFindings(entries: { name: string; text: string }[]) {
  const findings: string[] = []
  const pattern = /error TS\d+|npm ERR!|##\[error\]|Process completed with exit code|Error: |FAILED|not assignable/
  for (const entry of entries) {
    for (const line of entry.text.split('\n')) {
      if (!pattern.test(line)) continue
      const cleaned = line.replace(/^\S*Z\s*/, '').replace(/\u001b\[[0-9;]*m/g, '').trim()
      if (!cleaned) continue
      findings.push(`[${entry.name}] ${sanitizeError(cleaned)}`)
      if (findings.length >= MAX_FINDINGS) return findings
    }
  }
  return findings
}

async function fetchLogs(client: any, owner: string, repo: string, runId: number, maxBytes: number) {
  const headers: any = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'scripting-agent-git-skill' }
  const token = client.__token
  if (token) headers.Authorization = 'Bearer ' + token
  const response = await fetch(`https://api.github.com/repos/${owner}/${repo}/actions/runs/${runId}/logs`, { headers })
  if (!response.ok) fail('ACTIONS_LOGS_HTTP_' + response.status, 'Could not download run logs (HTTP ' + response.status + ')')
  const declared = response.headers && response.headers.get ? response.headers.get('content-length') : null
  if (declared && /^\d+$/.test(declared) && maxBytes && Number(declared) > maxBytes) {
    fail('ACTIONS_LOGS_TOO_LARGE', `Log archive ${declared} bytes exceeds maxTransferBytes=${maxBytes}`)
  }
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (maxBytes && bytes.length > maxBytes) fail('ACTIONS_LOGS_TOO_LARGE', `Log archive ${bytes.length} bytes exceeds maxTransferBytes=${maxBytes}`)
  const entries = extractZipTexts(bytes)
  return { bytes: bytes.length, files: entries.length, findings: collectFindings(entries) }
}

function normalizeLimit(value: number | undefined) {
  if (value === undefined || value === null) return DEFAULT_LIMIT
  if (!Number.isSafeInteger(value) || value < 1) fail('ACTIONS_INVALID', 'limit must be a positive integer')
  return Math.min(value, MAX_LIMIT)
}

function normalizeRunId(value: number | undefined) {
  if (value === undefined || value === null) return undefined
  if (!Number.isSafeInteger(value) || value < 1) fail('ACTIONS_INVALID', 'runId must be a positive integer')
  return value
}

function normalizeTimeout(value: number | undefined) {
  if (value === undefined || value === null) return 120000
  if (!Number.isSafeInteger(value) || value < 0) fail('ACTIONS_INVALID', 'timeoutMs must be a non-negative integer')
  return Math.min(value, MAX_WAIT_MS)
}

/**
 * Entry point used by the dispatcher.
 * `remoteUrl` comes from the repository's configured remote, so the skill never guesses a repository.
 */
export async function gitActions(remoteUrl: string, options: ActionsOptions = {}) {
  const op = (options.op || 'list').toLowerCase()
  if (!['list', 'run', 'logs', 'wait'].includes(op)) fail('ACTIONS_INVALID', "actions op must be 'list', 'run', 'logs' or 'wait'")
  const { owner, repo } = parseGitHubRemote(remoteUrl)
  const client: any = createClient(options.token)
  client.__token = options.token
  const limit = normalizeLimit(options.limit)
  const requestedRunId = normalizeRunId(options.runId)
  const maxLogBytes = options.maxTransferBytes === undefined ? DEFAULT_LOG_BYTES : options.maxTransferBytes

  if (op === 'list') {
    const runs = await listRuns(client, owner, repo, limit, options.ref)
    return { repository: `${owner}/${repo}`, op, runs, latest: runs[0] || null }
  }

  if (op === 'run' || op === 'logs') {
    const runId = requestedRunId || (await listRuns(client, owner, repo, 1, options.ref))[0]?.id
    if (!runId) fail('ACTIONS_NO_RUNS', 'No workflow runs found for this repository')
    if (op === 'run') {
      const detail = await getRun(client, owner, repo, runId)
      return { repository: `${owner}/${repo}`, op, ...detail }
    }
    const detail = await getRun(client, owner, repo, runId)
    const logs = await fetchLogs(client, owner, repo, runId, maxLogBytes)
    return { repository: `${owner}/${repo}`, op, run: detail.run, failedSteps: detail.failedSteps, logs }
  }

  // wait: poll the newest run until it completes or the deadline expires.
  const timeoutMs = normalizeTimeout(options.timeoutMs)
  const started = Date.now()
  let latest: any = null
  while (true) {
    const runs = await listRuns(client, owner, repo, 1, options.ref)
    latest = runs[0] || null
    if (latest && latest.status === 'completed') break
    if (Date.now() - started >= timeoutMs) {
      return { repository: `${owner}/${repo}`, op, timedOut: true, elapsedMs: Date.now() - started, latest }
    }
    options.onWait?.(latest)
    await new Promise<void>(resolve => setTimeout(resolve, 5000))
  }
  const detail = await getRun(client, owner, repo, latest.id)
  const result: any = { repository: `${owner}/${repo}`, op, elapsedMs: Date.now() - started, ...detail }
  if (latest.conclusion && latest.conclusion !== 'success' && latest.conclusion !== 'neutral') {
    try {
      result.logs = await fetchLogs(client, owner, repo, latest.id, maxLogBytes)
    } catch (error: any) {
      result.logError = sanitizeError(error?.message || String(error))
    }
  }
  return result
}
