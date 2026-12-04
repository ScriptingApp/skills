---
name: tg-hub
description: Read and write Telegram data over MTProto (telethon) with a local-first SQLite store. Sync group/channel messages locally, then search, filter, rank and compute stats offline. First sign-in is done through an inline login card (phone number -> code -> optional 2FA).
runtime: node
entry: scripts/backend.ts
metadata:
  display_name: "TG Hub"
  intent_patterns: "telegram, tg, tg-hub, sync telegram messages, search tg groups, telegram keywords, get tg messages, read tg chats, telegram login, 同步 tg 消息, 搜索 tg 群"
  required_tools: "run_shell_command"
---

# Purpose

Local-first Telegram data access over the **MTProto** protocol (via a vendored
`telethon`), not the Bot API. Messages are incrementally synced into a local
SQLite database and then queried offline.

Use this skill when the user asks to read/search/aggregate Telegram group or
channel messages, or to sign in to their Telegram account for the first time.

# Architecture

```
Telegram MTProto (telethon, vendored)  -- login card (login.tsx)
    |  sync / refresh (incremental)
Local SQLite  ~/.tg-hub/messages.db
    |  search / filter / today / recent / top_senders / timeline (offline)
Structured data
```

- The Python backend lives in `scripts/backend/` (a self-contained copy of the
  iOS-adapted tg-hub: `tg_api.py`, `tg_net.py`, `tg_session.py`, the `scripts/`
  package, and `vendor/` with pure-Python telethon + pyaes + rsa + pyasn1).
- It shares the session/DB with the `TG Client` script under `~/.tg-hub`
  (one main connection per Telegram session — a second session would trigger
  `AUTH_KEY_DUPLICATED` and revoke the login).
- `scripts/backend.ts` is the TypeScript bridge: it calls the backend via
  `Python.run` on the resident interpreter and returns the `@@TG@@{...}` JSON.
- Credentials (api_id / api_hash) live in `~/.tg-hub/api.json`; the login
  session lives in `~/.tg-hub/tg_hub.session`.

# First sign-in (inline login card)

tg-hub signs in with a **phone number**, not a bot token. Render the card
inline with a `scripting-file` block:

````markdown
```scripting-file
{
  "path": "<skill_dir>/scripts/login.tsx",
  "props": { "lang": "zh" }
}
```
````

- The card drives `send_code` -> `sign_in` -> (optional) `password` against the
  vendored backend itself. The verification code and two-step password stay in
  the card / on-device Python process and **never enter the conversation**.
- Flow: API credentials (api_id / api_hash, required — the public app id has
  been removed) -> phone -> code -> optional 2FA password.
- `props.lang` is optional (`"zh"` | `"en"`); it defaults to
  `Device.systemLanguageCode` (zh for Chinese, everything else English).
- `props.step` is optional (one of `apiId | apiHash | phone | code | password |
  done`) and is only used to preview a specific step; omit it for the real flow.
- `props.preferredColorScheme` (`"light"` | `"dark"`) optionally forces the
  color scheme; omit it to follow the system appearance.

# i18n

`scripts/i18n.ts` picks zh when `Device.systemLanguageCode` starts with `"zh"`,
otherwise English. English is the canonical dictionary; any key missing a
translation falls back to English. The login card adapts to light and dark
appearance (no forced color scheme).

# Commands (via backend.ts dispatch)

`scripts/backend.ts` exposes `dispatch(cmd, args)`. Online commands run on the
resident single connection (`tg_net.py`); offline commands hit the local SQLite.

| Type | Command | Args |
|------|---------|------|
| auth | `status` | `{ local?: boolean }` |
| auth | `send_code` | `{ phone }` |
| auth | `sign_in` | `{ code }` |
| auth | `password` | `{ password }` |
| auth | `set_api` | `{ api_id, api_hash }` |
| auth | `logout` | `{}` |
| online | `list_chats` | `{ chat_type? }` |
| online | `sync` | `{ chat, limit? }` |
| online | `refresh` | `{ limit_per_chat?, delay?, max_chats? }` |
| offline | `stats` | `{}` |
| offline | `local_chats` | `{}` |
| offline | `search` | `{ keyword, hours?, chat?, sender?, limit? }` |
| offline | `filter` | `{ keywords, hours?, chat? }` |
| offline | `today` | `{ chat? }` |
| offline | `recent` | `{ hours?, chat?, sender?, limit? }` |
| offline | `top_senders` | `{ chat?, hours?, limit? }` |
| offline | `timeline` | `{ chat?, hours?, granularity? }` |
| offline | `delete_chat` | `{ chat }` |

Example (from a script):

```ts
import { dispatch } from "./backend"
const r = await dispatch("search", { keyword: "hiring", hours: 48 })
```

# Notes

- Require your own `api_id` / `api_hash` from https://my.telegram.org (the
  public id is no longer accepted). The login card collects them on first use.
- Prefer offline reads; sync/refresh are the only networked, rate-limited
  writes. `refresh()` is recommended for daily incremental updates.
- Telegram allows one main connection per session — never run a second copy of
  this backend against the same account concurrently.
