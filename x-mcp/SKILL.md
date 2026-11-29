---
name: x-mcp
description: Manage an X (Twitter) account through X's official API — post, read timelines and mentions, search, bookmarks, follows, likes, lists, Spaces, trends, Chat. One-time authorization, then just run `node x.js <command>`; no MCP server registration required.
metadata:
  display_name: "X (Twitter) API"
  intent_patterns: "tweet, post to X, X timeline, search X posts, X bookmarks, manage X account, X API"
  required_tools: "run_shell_command"
---

# Purpose

X exposes its API v2 as a hosted MCP endpoint: `https://api.x.com/mcp` (Streamable HTTP, `serverInfo: xmcp`). This skill is a single-file, dependency-free node CLI (`x.js`) that wraps OAuth 2.0 and that endpoint into a few commands:

- Runs the OAuth 2.0 PKCE login itself, keeps tokens in the Keychain (`synchronizable: true`), refreshes them before expiry and stores the rotated refresh token.
- `tools` / `schema` / `call` read the upstream tool list and invoke it directly, so you get the whole X API surface without hand-maintaining a tool table.
- Nothing has to be registered in Scripting's MCP config — just run the command. (An optional `serve` mode still exists; see the end.)

# Prerequisite

A **Client ID** from the user's own X app (X has no dynamic client registration). If there isn't one, walk the user through [references/client-id.md](references/client-id.md).

# Usage

Run everything through the shell with the skill directory's real absolute path. Use one command per call — never wrap it in `sh -c`.

```bash
# Authorization status: logged in or not, token expiry, granted scopes
node "<skill_dir>/x.js" status

# First login / new scopes / different account
node "<skill_dir>/x.js" login --client-id "<CLIENT_ID>"
#   if the loopback callback was missed (browser stuck at 127.0.0.1:8080/callback?code=...)
node "<skill_dir>/x.js" login --complete "<full URL or code>"
```

`login` waits up to 150s for the callback. If the local callback server cannot start, it prints the URL and exits immediately — finish with `--complete` instead.

Day to day:

```bash
# List tools (~106), optionally filtered
node "<skill_dir>/x.js" tools
node "<skill_dir>/x.js" tools --search post
node "<skill_dir>/x.js" tools --json          # full descriptions and schemas

# Inspect a tool's input schema before calling it — do not guess arguments
node "<skill_dir>/x.js" schema create_posts

# Call a tool; args are a JSON string or a path to a JSON file
node "<skill_dir>/x.js" call get_users_me '{}'
node "<skill_dir>/x.js" call get_users_timeline '{"max_results":5}'
node "<skill_dir>/x.js" call search_posts_all '{"query":"scripting.app -is:retweet","max_results":10}'
node "<skill_dir>/x.js" call create_posts '{"text":"hello from Scripting"}'
node "<skill_dir>/x.js" call get_users_bookmarks '{"max_results":20}'

# Quick check + cleanup
node "<skill_dir>/x.js" me
node "<skill_dir>/x.js" logout
```

Output is JSON; `call` unwraps `content[0].text` and pretty-prints it. Failures exit non-zero and print `{ "error": ... }` or the upstream problem detail.

# How to work with it

1. **`status` first.** If `authorized: false`, log in; don't probe endpoints while unauthorized.
2. **`schema` before `call`.** Arguments are X API v2 parameters, verbatim. The tools you will reach for most:
   - `create_posts` — post (`text`, `media.media_ids`, `reply`, `quote_tweet_id`, `poll`)
   - `get_users_timeline`, `get_users_mentions` — own timeline and mentions
   - `search_posts_all`, `search_posts_recent` — search (`query` supports X search operators)
   - `get_users_bookmarks`, `create_users_bookmark`, `delete_users_bookmark`
   - `get_users_me_followers`, `get_users_me_following`, `users_id_block`
   - `media_upload` — images as base64 (needs the `media.write` scope, not in the default set)
3. **Confirm before writing.** Posts, follows, blocks and DMs go out as the user, cannot be undone, and consume quota. Never post content the user did not ask for.

# Troubleshooting

- `X_NOT_AUTHORIZED` — not logged in; run `login`.
- `X_TOKEN_EXCHANGE_FAILED` / `invalid_grant` — the code expired (a few minutes) or was already used; run `login` again. Same for a failed refresh: X rotates refresh tokens on every use.
- `X_UPSTREAM_UNAVAILABLE` — initializing `api.x.com/mcp` failed. Check `status` for token expiry, then try `me` to test plain REST.
- 401 — the CLI refreshes the access token and retries once. Still 401 means the grant was revoked elsewhere (a second client logging in with the same App kicks out the first); log in again.
- The `127.0.0.1:8080` callback never opens — in this runtime the http server must be started with `listen(port)` and **no host**; `listen(port, '127.0.0.1')` always fails with `ERR_HTTP_LISTEN_FAILED`. The CLI already does the right thing, but the port can still be taken; use `--complete` then.
- The Keychain is scoped per script: tokens live in this script's scope and other scripts cannot read them. Always use the same `x.js` so read and write share a scope.
- Quota: new developer accounts are Pay Per Use with a $0 balance; real calls fail until credits are added. Check with `call get_usage_credits '{}'`, buy credits at `console.x.com`.
- On 429, back off; do not retry in a loop.

# Optional: run it as an MCP server

If you want the X tools to show up as native MCP tools instead of shell calls, the same file can run as a stdio MCP server:

```
mcp configure
  operation: create
  name: "X (api.x.com)"
  transport: stdio
  command: node
  args: ["<skill_dir>/x.js", "serve"]
  cwd: "<skill_dir>"
  restart_policy: on_failure
```

`serve` mode additionally exposes `xauth_status` / `xauth_login_start` / `xauth_login_complete` / `xauth_whoami` / `xauth_logout`. Note that a stdio server only lives while the app is in the foreground with an active session; the CLI is simpler and steadier for day-to-day use.

# Compliance

Automated accounts must enable the "Automated" label, state in the bio that it is a bot and who runs it, and link to a human-managed account. AI-generated auto-replies require prior approval from X; bulk following and automated liking are prohibited. Violations get the app suspended or the account permanently banned.
