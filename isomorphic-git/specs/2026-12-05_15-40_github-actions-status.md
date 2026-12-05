# GitHub Actions status command (`actions`)

2026-12-05 — read-only CI visibility for the repository's remote.

## Problem

Verifying that a push actually deployed required leaving the skill: reading
`.github/workflows/*`, calling the Actions REST API with a hand-rolled script,
downloading the log ZIP and parsing it. Two real incidents in one session
(a `TS2345` typecheck failure) were only diagnosable that way.

## Command

`{"command":"actions","dir":"<worktree>","op":"list|run|logs|wait", ...}`

- Repository identity comes from the configured remote (`remote`, default
  `origin`), never from a caller-supplied slug.
- Supported remotes: `https://github.com/<owner>/<repo>[.git]`,
  credentialed HTTPS, and `git@github.com:<owner>/<repo>.git`.
  Anything else fails `ACTIONS_UNSUPPORTED_HOST`; a missing remote fails
  `ACTIONS_NO_REMOTE`.

## Ops

| op | Output |
|---|---|
| `list` | `runs[]` (newest first) + `latest`; `limit` default 5, max 20; `ref` filters branch |
| `run` | `run` + `jobs[]` (with steps) + `failedSteps[]`; `runId` defaults to newest |
| `logs` | run detail + `logs.findings[]` extracted from the log archive |
| `wait` | polls every 5s until the newest run completes or `timeoutMs` (default 120s, max 15min); on failure also returns `logs.findings`, or `logError` if the archive cannot be read |

## Safety

- Read-only: no repository lock, no worktree/index/ref writes. The command is
  routed through the same read-only `getExistingGitdir` path as
  `status`/`log`/`diff`.
- The Keychain token is read silently; the auth page is never opened by this
  command. Without a token only public repositories work.
- No token, request body or credentialed URL is echoed. Error messages are
  redacted and truncated to 300 chars.
- Log archives are capped by `maxTransferBytes` (default 16MiB) before parsing;
  over-budget archives fail `ACTIONS_LOGS_TOO_LARGE`.
- Findings are capped at 40 lines.

## Log archive parsing

GitHub log archives are ZIP files whose entries use data descriptors, so the
local header's compressed size is zero. `github-actions.ts` parses the central
directory and inflates each entry with `zlib.inflateRawSync`; it does not
depend on `FileManager.unzip` or on a temporary directory.

## Verification

- Offline contract test `scripts/__tests__/test-actions-remote-parse.ts`:
  7/7 pass (HTTPS, bare HTTPS, SSH scp syntax, credentialed HTTPS, empty
  remote, non-GitHub host, local path).
- Live against `thomfang/scripting-common-api`:
  - `op:"wait"` observed run 47494767502 complete with `conclusion:"success"`
    (all validate steps green) in ~6s.
  - `op:"list"` returned the three most recent runs with correct conclusions.
  - `op:"logs"` on the failed run 47492476415 extracted the real
    `error TS2345` line from `1_validate.txt` plus the failing step name.

## Not covered

- Non-GitHub providers (GitLab, Bitbucket) and GitHub Enterprise hosts.
- Re-running, cancelling or dispatching workflows (read-only by design).
- Log archives without a central directory (streamed ZIPs) are rejected.
