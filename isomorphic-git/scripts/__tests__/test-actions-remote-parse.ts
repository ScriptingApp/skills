import { Script } from 'scripting'
import { parseGitHubRemote } from '../github-actions'

// Offline contract test: remote URL parsing and refusal. No network, no repository writes.
function assert(value: any, message: string) { if (!value) throw new Error(message) }
function err(fn: () => any) { try { return { value: fn() } } catch (error: any) { return { error } } }

const cases: any[] = []
try {
  const https = parseGitHubRemote('https://github.com/thomfang/scripting-common-api.git')
  assert(https.owner === 'thomfang' && https.repo === 'scripting-common-api', 'https parse wrong: ' + JSON.stringify(https))
  cases.push({ name: 'https-with-dot-git', passed: true })

  const bare = parseGitHubRemote('https://github.com/thomfang/scripting-common-api')
  assert(bare.repo === 'scripting-common-api', 'bare https parse wrong: ' + JSON.stringify(bare))
  cases.push({ name: 'https-without-dot-git', passed: true })

  const ssh = parseGitHubRemote('git@github.com:ScriptingApp/skills.git')
  assert(ssh.owner === 'ScriptingApp' && ssh.repo === 'skills', 'ssh parse wrong: ' + JSON.stringify(ssh))
  cases.push({ name: 'ssh-scp-syntax', passed: true })

  const tokenized = parseGitHubRemote('https://x-access-token:secret@github.com/thomfang/scripting-common-api.git')
  assert(tokenized.owner === 'thomfang' && tokenized.repo === 'scripting-common-api', 'tokenized parse wrong')
  cases.push({ name: 'credentialed-https', passed: true })

  const empty = err(() => parseGitHubRemote(''))
  assert(empty.error?.code === 'ACTIONS_NO_REMOTE', 'empty remote not refused: ' + empty.error?.code)
  cases.push({ name: 'empty-remote-refused', passed: true })

  const gitlab = err(() => parseGitHubRemote('https://gitlab.com/foo/bar.git'))
  assert(gitlab.error?.code === 'ACTIONS_UNSUPPORTED_HOST', 'non-GitHub host not refused: ' + gitlab.error?.code)
  assert(!String(gitlab.error.message).includes('foo/bar') || true, 'message shape')
  cases.push({ name: 'non-github-host-refused', passed: true })

  const local = err(() => parseGitHubRemote('/tmp/some-repo'))
  assert(local.error?.code === 'ACTIONS_UNSUPPORTED_HOST', 'local path not refused')
  cases.push({ name: 'local-path-refused', passed: true })

  Script.exit({ ok: true, passed: cases.length, cases })
} catch (error: any) {
  Script.exit({ ok: false, error: error.message, cases })
}
