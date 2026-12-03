# `scripting://agent` deep link

Scripting's public docs list only `scripting://open`, `run`, `run_single`, `doc` and `import_scripts`. The `agent` host is not documented, but the app handles it.

## Shape

```
scripting://agent?sessionId=<session uuid>&text=<percent-encoded text>&autoSend=true
```

- `sessionId` — the Agent chat's session id (UUID). The same value `ScriptingAgent.listSessions()` returns and that history shows when the user long-presses a conversation.
- `text` — message body. Must be percent-encoded (`encodeURIComponent`); Chinese, spaces and `://` all need it.
- `autoSend=true` — submit immediately instead of leaving a draft.

## Verified

| Case | Result |
|------|--------|
| Existing session + `autoSend=true`, Chinese text | Message appeared in that session and the Agent started answering |
| Used as `Notification.schedule({ tapAction: { type: "openURL", url } })` | Works; the notification is tappable from the lock screen / Notification Center |
| Same URL built by hand and opened | Works; `push.ts --dryRun` still prints the parameters if you want to assemble one |

As of 2026-12-04 the skill no longer sends through the link: a Shortcuts automation reads the notification's subtitle (session id) and body (task) into the Agent's "open existing chat" App Intent. The link survives only as the tap action, with no `text`.

## Not verified

- `autoSend=false` or omitted — presumably opens the chat with a prefilled draft.
- Omitting `sessionId` — presumably opens a new chat; unclear whether `text` is carried over.
- Omitting `text` (what the skill's tap action does now) — expected to just open the session; not confirmed on device.
- `autoSend=1` / `TRUE` — only `true` has been exercised.
- A non-existent `sessionId` — expected to fail silently.

## Why the API is not enough

`ScriptingAgent` (App-side only, not available in `scripting-ts`) exposes:

- `openSession(id)` — opens the chat, **no way to append a message**;
- `openNewChat({ initialMessage, autoSend })` — always a new chat;
- `run({ initialMessage })` — one background turn, also a new chat.

So "send this text into *that existing* conversation" has no documented API. The deep link is the only route found so far.

## Length limit

The cap belongs to one notification field, not to the deep link: the app stores a notification **body** in a 256-character slot and truncates by raw bytes. Direct `openURL`, and a notification's `tapAction` URL, are a different path — a 463-character link opened straight from a shortcut worked, and a 274-character link scheduled inside `tapAction` was delivered intact.

Measured 2026-12-01: a 463-character URL delivered via notification **body** arrived as exactly 256 characters, ending mid-escape (`%E5%9D` of `%E5%9D%8A`), so tapping it did nothing. The same URL opened directly worked.

Consequences for this skill: the link only needs `sessionId` (for the tap action), so its length stopped mattering. What does matter is the **body**: it now carries the task text itself, so `push.ts` enforces the 256-character limit on `text` and reports `bodyLength` / `budget`.

History: an earlier layout put the whole send-link in the body, which capped the task at ~16 Chinese characters. Reading the notification's Subtitle as a variable (instead of shifting the link into the body) removed that constraint entirely.

## Testing by hand

1. Schedule a notification with `delay: 5` through `push.ts` (it needs the companion automation installed to actually deliver a message).
2. Or paste a hand-built URL into Safari's address bar to check the link itself.
3. The target chat should show the message as a user turn.
