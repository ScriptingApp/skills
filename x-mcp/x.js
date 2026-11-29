#!/usr/bin/env node
'use strict'

/**
 * x.js — X (api.x.com/mcp) client for Scripting.
 *
 * CLI:  node "<skill_dir>/x.js" <command> [args]
 * MCP:  node "<skill_dir>/x.js" serve      (stdio MCP server, optional)
 *
 * Handles X OAuth 2.0 (Authorization Code + PKCE S256) itself, keeps the
tokens in the Keychain (synchronizable: true) and refreshes them on expiry.
 */

const http = require('node:http')
const nodeCrypto = require('node:crypto')

const UPSTREAM_BASE = 'https://api.x.com/mcp'
const TOKEN_URL = 'https://api.x.com/2/oauth2/token'
const AUTHORIZE_URL = 'https://x.com/i/oauth2/authorize'
const USERINFO_URL = 'https://api.x.com/2/users/me'
const REDIRECT_URI = 'http://127.0.0.1:8080/callback'
const CALLBACK_PORT = 8080
const CALLBACK_PATH = '/callback'
const PROTOCOL_VERSION = '2025-06-18'
const BRIDGE_VERSION = '0.1.0'

const DEFAULT_SCOPES = [
  'tweet.read', 'tweet.write',
  'users.read',
  'follows.read', 'follows.write',
  'like.read', 'like.write',
  'bookmark.read', 'bookmark.write',
  'offline.access',
].join(' ')

const K = {
  access: 'x_access_token',
  refresh: 'x_refresh_token',
  expires: 'x_expires_at',
  clientId: 'x_client_id',
  clientSecret: 'x_client_secret',
  scopes: 'x_scopes',
  verifier: 'x_pkce_verifier',
  state: 'x_auth_state',
  scope: 'x_granted_scope',
  readOnly: 'x_read_only',
}
const SYNC = { synchronizable: true, accessibility: 'first_unlock' }

// ---------------------------------------------------------------- helpers

var IS_CLI = false

function log() {
  if (IS_CLI && !process.env.X_DEBUG) return
  try {
    process.stderr.write('[x-mcp] ' + Array.prototype.join.call(arguments, ' ') + '\n')
  } catch (_) {}
}

const isThenable = (v) => v && typeof v.then === 'function'

async function kcGet(key) {
  try {
    const v = Keychain.get(key, SYNC)
    return isThenable(v) ? await v : v
  } catch (e) {
    log('keychain get failed', key, e && e.message)
    return null
  }
}

async function kcSet(key, value) {
  try {
    const v = Keychain.set(key, String(value), SYNC)
    if (isThenable(v)) await v
    return true
  } catch (e) {
    log('keychain set failed', key, e && e.message)
    return false
  }
}

async function kcDel(key) {
  try {
    const v = Keychain.remove(key, SYNC)
    if (isThenable(v)) await v
  } catch (e) {
    log('keychain remove failed', key, e && e.message)
  }
}

function b64url(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8')
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function randomBytes(n) {
  if (nodeCrypto && typeof nodeCrypto.randomBytes === 'function') return nodeCrypto.randomBytes(n)
  const arr = new Uint8Array(n)
  globalThis.crypto.getRandomValues(arr)
  return Buffer.from(arr)
}

async function sha256(text) {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Buffer.from(digest)
}

async function withTimeout(promise, ms, label) {
  let timer = null
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout after ' + ms + 'ms: ' + (label || 'request'))), ms)
  })
  try {
    return await Promise.race([promise, timeout])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

// ---------------------------------------------------------------- token handling

let readOnlyCache = null

async function isReadOnly() {
  if (readOnlyCache === null) readOnlyCache = String((await kcGet(K.readOnly)) || '') === 'true'
  return readOnlyCache
}

async function upstreamUrl() {
  return (await isReadOnly()) ? UPSTREAM_BASE + '?read_only=true' : UPSTREAM_BASE
}

async function saveTokens(payload) {
  if (!payload || !payload.access_token) throw new Error('token endpoint returned no access_token')
  await kcSet(K.access, payload.access_token)
  if (payload.refresh_token) await kcSet(K.refresh, payload.refresh_token)
  const ttl = Number(payload.expires_in || 7200)
  await kcSet(K.expires, String(Date.now() + ttl * 1000))
  if (payload.scope) await kcSet(K.scope, payload.scope)
}

async function refreshAccessToken() {
  const rt = await kcGet(K.refresh)
  if (!rt) throw new Error('X_NOT_AUTHORIZED')
  const cid = await kcGet(K.clientId)
  const secret = await kcGet(K.clientSecret)
  if (!cid) throw new Error('X_CLIENT_ID_MISSING')

  const body = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: rt })
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded' }
  if (secret) {
    headers.Authorization = 'Basic ' + Buffer.from(cid + ':' + secret).toString('base64')
  } else {
    body.set('client_id', cid)
  }

  const res = await withTimeout(fetch(TOKEN_URL, { method: 'POST', headers, body }), 30000, 'refresh')
  const text = await res.text()
  if (!res.ok) {
    log('refresh failed', res.status, text.slice(0, 300))
    throw new Error('X_REFRESH_FAILED ' + res.status + ' ' + text.slice(0, 200))
  }
  const payload = JSON.parse(text)
  await saveTokens(payload)
  log('access token refreshed')
  return payload.access_token
}

async function ensureAccessToken(force) {
  const at = await kcGet(K.access)
  const exp = Number((await kcGet(K.expires)) || 0)
  if (!force && at && (!exp || Date.now() < exp - 120000)) return at
  return refreshAccessToken()
}

// ---------------------------------------------------------------- OAuth login

let callbackServer = null
let pendingLogin = null
let lastCallbackError = null

function htmlPage(title, detail) {
  return (
    '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<style>body{font:16px -apple-system,system-ui;padding:48px 24px;text-align:center;color:#111}' +
    'h1{font-size:20px;margin:0 0 12px}p{color:#555;line-height:1.5}</style>' +
    '<h1>' + title + '</h1><p>' + detail + '</p>'
  )
}

async function exchangeCode(code, verifier) {
  const cid = await kcGet(K.clientId)
  const secret = await kcGet(K.clientSecret)
  if (!cid) throw new Error('X_CLIENT_ID_MISSING')
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: REDIRECT_URI,
    code_verifier: verifier,
  })
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded' }
  if (secret) {
    headers.Authorization = 'Basic ' + Buffer.from(cid + ':' + secret).toString('base64')
  } else {
    body.set('client_id', cid)
  }
  const res = await withTimeout(fetch(TOKEN_URL, { method: 'POST', headers, body }), 30000, 'token exchange')
  const text = await res.text()
  if (!res.ok) throw new Error('X_TOKEN_EXCHANGE_FAILED ' + res.status + ' ' + text.slice(0, 300))
  const payload = JSON.parse(text)
  await saveTokens(payload)
  await kcDel(K.verifier)
  await kcDel(K.state)
  pendingLogin = null
  upReady = false // new token, drop the upstream session
  log('oauth login completed')
  return payload
}

function startCallbackServer() {
  if (callbackServer) return callbackServer
  callbackServer = http.createServer(async (req, res) => {
    let url
    try {
      url = new URL(req.url, 'http://127.0.0.1:' + CALLBACK_PORT)
    } catch (_) {
      res.writeHead(400).end('bad request')
      return
    }
    if (url.pathname !== CALLBACK_PATH) {
      res.writeHead(404).end(htmlPage('Not found', 'Head back to Scripting and try again.'))
      return
    }
    const code = url.searchParams.get('code')
    const state = url.searchParams.get('state')
    const err = url.searchParams.get('error')

    if (err) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(htmlPage('Authorization cancelled', String(err) + ' — go back to Scripting to start again.'))
      return
    }
    if (!code) {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(htmlPage('Callback has no code', 'Go back to Scripting and start the login again.'))
      return
    }
    const expectState = await kcGet(K.state)
    if (expectState && state && state !== expectState) {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(htmlPage('State mismatch', 'Rejected for safety. Go back to Scripting and start again.'))
      return
    }
    try {
      const verifier = await kcGet(K.verifier)
      if (!verifier) throw new Error('PKCE verifier missing, restart login')
      await exchangeCode(code, verifier)
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(htmlPage('Authorized ✓', 'Token saved. You can go back to Scripting now.'))
    } catch (e) {
      log('callback exchange failed', e && e.message)
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(htmlPage('Token exchange failed', String((e && e.message) || e).slice(0, 200)))
    }
  })
  callbackServer.on('error', (e) => {
    lastCallbackError = (e && (e.code || '') + ' ' + (e.message || '')).trim()
    log('callback server error', lastCallbackError)
  })
  // Only listen(port) without a host works in this runtime;
  // listen(port, '127.0.0.1') fails with ERR_HTTP_LISTEN_FAILED (Swifter).
  try {
    callbackServer.listen(CALLBACK_PORT, () => log('callback server listening on ' + CALLBACK_PORT))
  } catch (e) {
    lastCallbackError = (e && e.message) || String(e)
    log('callback server listen threw', lastCallbackError)
  }
  return callbackServer
}

async function loginStart(args) {
  const a = args || {}
  if (typeof a.client_id === 'string' && a.client_id.trim()) await kcSet(K.clientId, a.client_id.trim())
  if (typeof a.client_secret === 'string' && a.client_secret.trim()) await kcSet(K.clientSecret, a.client_secret.trim())
  if (typeof a.scopes === 'string' && a.scopes.trim()) await kcSet(K.scopes, a.scopes.trim())
  if (typeof a.read_only === 'boolean') {
    await kcSet(K.readOnly, a.read_only ? 'true' : 'false')
    readOnlyCache = a.read_only
    upReady = false
    upSession = null
  }

  const clientId = await kcGet(K.clientId)
  if (!clientId) {
    return {
      ok: false,
      error: 'X_CLIENT_ID_MISSING',
      hint: 'Create an OAuth 2.0 app in the X Developer Console first, then pass its Client ID as client_id.',
    }
  }

  const scopes = (await kcGet(K.scopes)) || DEFAULT_SCOPES
  const verifier = b64url(randomBytes(32))
  const challenge = b64url(await sha256(verifier))
  const state = b64url(randomBytes(16))
  await kcSet(K.verifier, verifier)
  await kcSet(K.state, state)
  await kcSet(K.scopes, scopes)

  startCallbackServer()
  pendingLogin = { startedAt: Date.now() }

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    scope: scopes,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  })
  return {
    ok: true,
    url: AUTHORIZE_URL + '?' + params.toString(),
    redirect_uri: REDIRECT_URI,
    scopes,
    callback_listening: Boolean(callbackServer && callbackServer.listening),
    callback_error: lastCallbackError,
    note:
      'Open this URL in Safari and approve. The browser then redirects to ' + REDIRECT_URI +
      '. If the app was suspended and the callback was missed, pass the code= value from the address bar (or the whole URL) to xauth_login_complete.',
  }
}

async function loginComplete(args) {
  const a = args || {}
  let code = typeof a.code === 'string' ? a.code.trim() : ''
  if (!code) return { ok: false, error: 'CODE_REQUIRED' }
  if (/^https?:\/\//i.test(code) || code.includes('code=')) {
    try {
      const u = new URL(code, 'http://127.0.0.1' + CALLBACK_PATH)
      code = u.searchParams.get('code') || code
    } catch (_) {}
  }
  const verifier = await kcGet(K.verifier)
  if (!verifier) return { ok: false, error: 'NO_PENDING_LOGIN', hint: 'Call xauth_login_start first to create the PKCE verifier.' }
  await exchangeCode(code, verifier)
  return { ok: true, authorized: true }
}

async function status() {
  const at = await kcGet(K.access)
  const rt = await kcGet(K.refresh)
  const exp = Number((await kcGet(K.expires)) || 0)
  const clientId = await kcGet(K.clientId)
  const scope = await kcGet(K.scope)
  const keys = (function () {
    try {
      const v = Keychain.keys(SYNC)
      return Array.isArray(v) ? v : null
    } catch (_) {
      return null
    }
  })()
  return {
    authorized: Boolean(at && rt),
    hasAccessToken: Boolean(at),
    hasRefreshToken: Boolean(rt),
    expiresAt: exp ? new Date(exp).toISOString() : null,
    expired: exp ? Date.now() >= exp : null,
    clientIdConfigured: Boolean(clientId),
    grantedScope: scope || null,
    readOnly: await isReadOnly(),
    pendingLogin: Boolean(pendingLogin),
    callbackServerListening: Boolean(callbackServer && callbackServer.listening),
    callbackError: lastCallbackError,
    keychainKeys: keys,
  }
}

async function whoami() {
  const token = await ensureAccessToken()
  const fields = 'id,name,username,description,profile_image_url,public_metrics,verified,created_at'
  const res = await withTimeout(
    fetch(USERINFO_URL + '?user.fields=' + encodeURIComponent(fields), {
      headers: { Authorization: 'Bearer ' + token },
    }),
    30000,
    'users/me'
  )
  const text = await res.text()
  if (!res.ok) return { ok: false, status: res.status, body: text.slice(0, 500) }
  return { ok: true, user: JSON.parse(text).data }
}

// ---------------------------------------------------------------- upstream MCP client

let rpcSeq = 1000
let upSession = null // Mcp-Session-Id
let upReady = false

function upstreamHeaders(token, extra) {
  const h = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    'MCP-Protocol-Version': PROTOCOL_VERSION,
    'User-Agent': 'x-mcp-bridge/' + BRIDGE_VERSION,
  }
  if (token) h.Authorization = 'Bearer ' + token
  if (upSession) h['Mcp-Session-Id'] = upSession
  return Object.assign(h, extra || {})
}

function parseSseBlocks(text) {
  const out = []
  const blocks = text.split(/\r?\n\r?\n/)
  for (const block of blocks) {
    if (!block.trim()) continue
    const data = block
      .split(/\r?\n/)
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trimStart())
      .join('\n')
    if (!data) continue
    try {
      out.push(JSON.parse(data))
    } catch (_) {}
  }
  return out
}

async function readRpcResponse(res, id) {
  const ct = (res.headers.get('content-type') || '').toLowerCase()
  if (!ct.includes('event-stream')) {
    const text = await res.text()
    if (!text.trim()) return null
    try {
      const parsed = JSON.parse(text)
      return Array.isArray(parsed) ? parsed.find((m) => m && m.id === id) || parsed[0] : parsed
    } catch (_) {
      const msgs = parseSseBlocks(text)
      return msgs.find((m) => m && m.id === id) || msgs[0] || null
    }
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let acc = ''
  let found = null
  try {
    while (!found) {
      const { value, done } = await reader.read()
      if (done) break
      acc += decoder.decode(value, { stream: true })
      let idx
      while (!found && (idx = acc.indexOf('\n\n')) >= 0) {
        const block = acc.slice(0, idx)
        acc = acc.slice(idx + 2)
        for (const msg of parseSseBlocks(block + '\n\n')) {
          if (msg && msg.id === id) found = msg
        }
      }
    }
  } catch (e) {
    log('sse read error', e && e.message)
  } finally {
    try {
      await reader.cancel()
    } catch (_) {}
  }
  return found
}

async function postUpstream(token, payload, timeoutMs) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs || 60000)
  try {
    const res = await fetch(await upstreamUrl(), {
      method: 'POST',
      headers: upstreamHeaders(token),
      body: JSON.stringify(payload),
      signal: controller.signal,
    })
    return res
  } finally {
    clearTimeout(timer)
  }
}

async function upstreamInitialize(token) {
  const id = ++rpcSeq
  const res = await postUpstream(token, {
    jsonrpc: '2.0',
    id,
    method: 'initialize',
    params: {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: 'x-mcp-bridge', version: BRIDGE_VERSION },
    },
  })
  if (res.status === 401) return { unauthorized: true }
  const sid = res.headers.get('mcp-session-id')
  if (sid) upSession = sid
  const msg = await readRpcResponse(res, id)
  if (!res.ok || !msg || msg.error) {
    log('upstream initialize failed', res.status, JSON.stringify(msg).slice(0, 300))
    return { failed: true, status: res.status, message: msg }
  }
  // notifications/initialized
  try {
    await postUpstream(token, { jsonrpc: '2.0', method: 'notifications/initialized' }, 20000)
  } catch (e) {
    log('initialized notification failed', e && e.message)
  }
  upReady = true
  log('upstream initialized', msg.result && msg.result.serverInfo ? JSON.stringify(msg.result.serverInfo) : '')
  return { ok: true, result: msg.result }
}

async function ensureUpstream() {
  if (upReady) return { ok: true }
  const token = await ensureAccessToken()
  return upstreamInitialize(token)
}

async function upstreamRpc(method, params, opts) {
  const options = opts || {}
  let ready = await ensureUpstream()
  if (ready.unauthorized) {
    await refreshAccessToken()
    upReady = false
    ready = await ensureUpstream()
  }
  if (!ready.ok) {
    const err = new Error('X_UPSTREAM_UNAVAILABLE')
    err.detail = ready
    throw err
  }

  const attempt = async (token) => {
    const id = ++rpcSeq
    const res = await postUpstream(token, { jsonrpc: '2.0', id, method, params }, options.timeoutMs || 60000)
    if (res.status === 401) return { retry: true }
    if (res.status === 404 && upSession) {
      upReady = false
    }
    const msg = await readRpcResponse(res, id)
    if (!res.ok && !msg) {
      return { error: { code: res.status, message: 'upstream HTTP ' + res.status } }
    }
    return { msg }
  }

  let token = await ensureAccessToken()
  let out = await attempt(token)
  if (out.retry) {
    token = await refreshAccessToken()
    upReady = false
    await ensureUpstream()
    out = await attempt(token)
  }
  if (out.retry) throw new Error('X_TOKEN_REJECTED')
  return out
}

// ---------------------------------------------------------------- local tools

const LOCAL_TOOLS = [
  {
    name: 'xauth_status',
    description: 'Show X auth status: whether tokens exist, when they expire, granted scope, and the Keychain keys this tool wrote.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'xauth_login_start',
    description:
      'Start X OAuth 2.0 (PKCE) login. Returns an authorize URL to open in Safari and listens on 127.0.0.1:8080 for the callback. Accepts optional client_id / client_secret / scopes.',
    inputSchema: {
      type: 'object',
      properties: {
        client_id: { type: 'string', description: 'X OAuth 2.0 Client ID (required on first login)' },
        client_secret: { type: 'string', description: 'Only for confidential clients' },
        scopes: { type: 'string', description: 'Space-separated scopes; defaults to the core read/write set' },
        read_only: { type: 'boolean', description: 'When true the upstream URL gets ?read_only=true and only read tools are exposed' },
      },
    },
  },
  {
    name: 'xauth_login_complete',
    description:
      'Finish login when the loopback callback was missed: pass the code from the address bar, or the whole redirect URL.',
    inputSchema: {
      type: 'object',
      properties: { code: { type: 'string', description: 'The code, or the full redirect URL' } },
      required: ['code'],
    },
  },
  {
    name: 'xauth_whoami',
    description: 'Call GET /2/users/me to verify the token; returns the authorized account id / username / follower counts.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'xauth_logout',
    description: 'Delete the stored X tokens from the Keychain; next use requires re-authorization.',
    inputSchema: { type: 'object', properties: {} },
  },
]

const LOCAL_TOOL_NAMES = new Set(LOCAL_TOOLS.map((t) => t.name))

function textResult(payload, isError) {
  return {
    content: [{ type: 'text', text: typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2) }],
    isError: Boolean(isError),
  }
}

async function callLocalTool(name, args) {
  if (name === 'xauth_status') return textResult(await status())
  if (name === 'xauth_login_start') return textResult(await loginStart(args))
  if (name === 'xauth_login_complete') return textResult(await loginComplete(args))
  if (name === 'xauth_whoami') {
    const out = await whoami()
    return textResult(out, !out.ok)
  }
  if (name === 'xauth_logout') {
    for (const key of [K.access, K.refresh, K.expires, K.scope, K.verifier, K.state]) await kcDel(key)
    upReady = false
    upSession = null
    return textResult({ ok: true, authorized: false })
  }
  return textResult({ error: 'unknown local tool ' + name }, true)
}

// ---------------------------------------------------------------- CLI

const ARGV = process.argv.slice(2)
const FIRST = ARGV[0]
const CLI_MODE = Boolean(FIRST) && FIRST !== 'serve' && FIRST !== '--mcp'
IS_CLI = CLI_MODE

function out(text) {
  process.stdout.write(text.endsWith('\n') ? text : text + '\n')
}

function finish(payload, code) {
  if (payload !== undefined) out(typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2))
  setTimeout(() => process.exit(code || 0), 120)
}

function parseFlags(args) {
  const flags = { _: [] }
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a.startsWith('--')) {
      const key = a.slice(2)
      const next = args[i + 1]
      if (next === undefined || next.startsWith('--')) {
        flags[key] = true
      } else {
        flags[key] = next
        i++
      }
    } else {
      flags._.push(a)
    }
  }
  return flags
}

async function remoteTools() {
  const res = await listTools()
  return { tools: res.tools.filter((t) => !LOCAL_TOOL_NAMES.has(t.name)), warning: res.warning }
}

async function cmdStatus() {
  finish(await status())
}

async function cmdTools(flags) {
  const { tools, warning } = await remoteTools()
  const search = typeof flags.search === 'string' ? flags.search.toLowerCase() : null
  const filtered = search
    ? tools.filter((t) => (t.name + ' ' + (t.description || '')).toLowerCase().includes(search))
    : tools
  if (flags.json) return finish({ count: filtered.length, warning, tools: filtered })
  const lines = []
  if (warning) lines.push('warning: ' + warning)
  for (const t of filtered) {
    const desc = (t.description || '').replace(/\s+/g, ' ').trim()
    lines.push(t.name + (desc ? '  — ' + (flags.full ? desc : desc.slice(0, 110)) : ''))
  }
  lines.push('', filtered.length + ' X tools' + (search ? ' matching "' + search + '"' : ''))
  finish(lines.join('\n'))
}

async function cmdSchema(flags) {
  const name = flags._[0]
  if (!name) return finish({ error: 'usage: node x.cjs schema <tool-name>' }, 2)
  const { tools } = await remoteTools()
  const tool = tools.find((t) => t.name === name)
  if (!tool) return finish({ error: 'unknown tool ' + name }, 3)
  finish({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema })
}

async function cmdCall(flags) {
  const name = flags._[0]
  if (!name) return finish({ error: "usage: node x.cjs call <tool-name> '<json-args>'" }, 2)
  const raw = flags._[1]
  let args = {}
  if (raw) {
    try {
      args = JSON.parse(raw)
    } catch (e) {
      try {
        args = JSON.parse(require('node:fs').readFileSync(raw, 'utf8'))
      } catch (e2) {
        return finish({ error: 'cannot parse args: ' + (e && e.message) }, 2)
      }
    }
  }
  const res = await upstreamRpc('tools/call', { name, arguments: args }, { timeoutMs: 90000 })
  if (!res || !res.msg) return finish({ error: (res && res.error) || 'empty upstream response' }, 1)
  if (res.msg.error) return finish({ error: res.msg.error }, 1)
  const result = res.msg.result || {}
  const texts = (result.content || []).filter((c) => c.type === 'text').map((c) => c.text)
  if (flags.json) return finish(result, result.isError ? 1 : 0)
  if (texts.length === 1) {
    let body = texts[0]
    try {
      body = JSON.stringify(JSON.parse(body), null, 2)
    } catch (_) {}
    return finish(body, result.isError ? 1 : 0)
  }
  finish(texts.length ? texts.join('\n---\n') : JSON.stringify(result, null, 2), result.isError ? 1 : 0)
}

async function cmdMe() {
  const res = await whoami()
  finish(res, res.ok ? 0 : 1)
}

async function cmdLogout() {
  for (const key of [K.access, K.refresh, K.expires, K.scope, K.verifier, K.state]) await kcDel(key)
  upReady = false
  upSession = null
  finish({ ok: true, authorized: false })
}

async function cmdLogin(flags) {
  if (flags.complete) {
    const res = await loginComplete({ code: String(flags.complete) })
    return finish(res, res.ok ? 0 : 1)
  }
  const start = await loginStart({
    client_id: typeof flags['client-id'] === 'string' ? flags['client-id'] : undefined,
    client_secret: typeof flags['client-secret'] === 'string' ? flags['client-secret'] : undefined,
    scopes: typeof flags.scopes === 'string' ? flags.scopes : undefined,
    read_only: Boolean(flags['read-only']),
  })
  if (!start.ok) return finish(start, 1)
  out(start.url)
  out('redirect_uri: ' + start.redirect_uri)
  out('scopes: ' + start.scopes)
  const waitSec = Number(flags.wait || 150)
  if (!start.callback_listening) {
    out('')
    out('The local callback server did not start. After approving, the browser will stop at ' + start.redirect_uri + '?state=...&code=...')
    out("Pass that whole URL to: node x.js login --complete '<url or code>'")
    return finish(undefined, 1)
  }
  out('')
  out('Waiting for the callback (up to ' + waitSec + 's)…')
  const deadline = Date.now() + waitSec * 1000
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(() => r(), 1500))
    if (await kcGet(K.access)) {
      const info = await whoami()
      return finish({ ok: true, authorized: true, user: info.ok ? info.user : null })
    }
  }
  finish({ ok: false, error: 'CALLBACK_TIMEOUT', hint: "Finish with node x.js login --complete '<url>'" }, 1)
}

async function runCli(cmd, args) {
  const flags = parseFlags(args)
  switch (cmd) {
    case 'status':
    case '--selftest':
      return cmdStatus()
    case 'tools':
      return cmdTools(flags)
    case 'schema':
      return cmdSchema(flags)
    case 'call':
      return cmdCall(flags)
    case 'me':
      return cmdMe()
    case 'login':
      return cmdLogin(flags)
    case 'logout':
      return cmdLogout()
    case 'help':
    case '--help':
    default:
      return finish(
        [
          'x.js — local client for X (api.x.com/mcp)',
          '',
          '',
          '  status                                auth status / token expiry',
          '  tools [--search kw] [--json] [--full]  list X tools',
          '  schema <tool>                         input schema for one tool',
          "  call <tool> '<json>' [--json]         call a tool (args: JSON string or file path)",
          '  me                                    shortcut for GET /2/users/me',
          '  login [--client-id id] [--scopes s] [--read-only] [--wait 150]',
          "  login --complete '<url|code>'         finish when the callback was missed",
          '  logout                                delete stored tokens',
          '  serve                                 (optional) run as a stdio MCP server',
        ].join('\n'),
        cmd === 'help' || cmd === '--help' ? 0 : 2
      )
  }
}

if (CLI_MODE) {
  runCli(FIRST, ARGV.slice(1)).catch((e) => finish({ error: (e && e.message) || String(e) }, 1))
}

// ---------------------------------------------------------------- MCP stdio loop

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n')
}

function sendResult(id, result) {
  send({ jsonrpc: '2.0', id, result })
}

function sendError(id, code, message, data) {
  send({ jsonrpc: '2.0', id, error: { code, message, ...(data ? { data } : {}) } })
}

async function listTools() {
  let upstreamTools = []
  let warning = null
  try {
    const out = await upstreamRpc('tools/list', {}, { timeoutMs: 45000 })
    if (out && out.msg && out.msg.result && Array.isArray(out.msg.result.tools)) {
      upstreamTools = out.msg.result.tools
    } else if (out && out.error) {
      warning = 'upstream error ' + JSON.stringify(out.error).slice(0, 200)
    }
  } catch (e) {
    warning = (e && e.message) || String(e)
    if (e && e.detail) warning += ' ' + JSON.stringify(e.detail).slice(0, 200)
  }
  return { tools: LOCAL_TOOLS.concat(upstreamTools), warning }
}

async function handleMessage(msg) {
  if (!msg || typeof msg !== 'object') return
  const method = msg.method
  const id = msg.id
  const isNotification = id === undefined || id === null

  try {
    if (method === 'initialize') {
      sendResult(id, {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'x-mcp-bridge', version: BRIDGE_VERSION },
        instructions:
          'Local bridge for the X API. When unauthorized, call xauth_login_start for an authorize URL, then use the X tools.',
      })
      // warm up upstream without blocking
      ensureUpstream().catch((e) => log('warmup failed', e && e.message))
      return
    }
    if (isNotification) return
    if (method === 'ping') return sendResult(id, {})
    if (method === 'tools/list') {
      const { tools, warning } = await listTools()
      log('tools/list ->', tools.length, 'tools', warning ? '(warning: ' + warning + ')' : '')
      return sendResult(id, { tools, ...(warning ? { _warning: warning } : {}) })
    }
    if (method === 'tools/call') {
      const name = (msg.params && msg.params.name) || ''
      const args = (msg.params && msg.params.arguments) || {}
      if (LOCAL_TOOL_NAMES.has(name)) {
        return sendResult(id, await callLocalTool(name, args))
      }
      const out = await upstreamRpc('tools/call', { name, arguments: args }, { timeoutMs: 90000 })
      if (out && out.msg) {
        if (out.msg.error) {
          return sendResult(id, textResult({ upstreamError: out.msg.error }, true))
        }
        return sendResult(id, out.msg.result)
      }
      return sendResult(id, textResult({ upstreamError: out && out.error }, true))
    }
    if (method === 'resources/list') return sendResult(id, { resources: [] })
    if (method === 'prompts/list') return sendResult(id, { prompts: [] })
    return sendError(id, -32601, 'Method not found: ' + String(method))
  } catch (e) {
    const message = (e && e.message) || String(e)
    log('handler error', method, message)
    if (message === 'X_NOT_AUTHORIZED') {
      return sendResult(
        id,
        textResult(
          { error: 'X_NOT_AUTHORIZED', hint: 'Not authorized. Call xauth_login_start for an authorize URL, finish it in the browser, then retry.' },
          true
        )
      )
    }
    return sendError(id, -32603, message)
  }
}

let buffer = ''
let queue = Promise.resolve()

function enqueue(line) {
  let msg
  try {
    msg = JSON.parse(line)
  } catch (e) {
    log('bad json line', line.slice(0, 120))
    return
  }
  queue = queue.then(() => handleMessage(msg)).catch((e) => log('queue error', e && e.message))
}

if (!CLI_MODE) {
  process.stdin.setEncoding('utf8')
  process.stdin.on('data', (chunk) => {
    buffer += chunk
    let idx
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, idx).trim()
      buffer = buffer.slice(idx + 1)
      if (line) enqueue(line)
    }
  })
  process.stdin.on('end', () => {
    log('stdin closed, waiting for in-flight work')
    const bail = setTimeout(() => process.exit(0), 15000)
    queue.finally(() => {
      // give stdout a moment to flush; process.exit does not flush
      setTimeout(() => {
        clearTimeout(bail)
        process.exit(0)
      }, 300)
    })
  })
  process.on('uncaughtException', (e) => log('uncaught', e && e.stack ? e.stack.split('\n')[0] : e))
  process.on('unhandledRejection', (e) => log('unhandled rejection', (e && e.message) || String(e)))
  log('x.js serving MCP over stdio')
}
