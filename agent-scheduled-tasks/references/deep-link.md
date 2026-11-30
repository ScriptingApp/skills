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
| Same URL built by the skill script (`scripts/push.ts`) | Works, `dryRun` output can be pasted into Safari to test by hand |

## Not verified

- `autoSend=false` or omitted — presumably opens the chat with a prefilled draft.
- Omitting `sessionId` — presumably opens a new chat; unclear whether `text` is carried over.
- Empty `text` — probably just opens the session.
- `autoSend=1` / `TRUE` — only `true` has been exercised.
- A non-existent `sessionId` — expected to fail silently.

## Why the API is not enough

`ScriptingAgent` (App-side only, not available in `scripting-ts`) exposes:

- `openSession(id)` — opens the chat, **no way to append a message**;
- `openNewChat({ initialMessage, autoSend })` — always a new chat;
- `run({ initialMessage })` — one background turn, also a new chat.

So "send this text into *that existing* conversation" has no documented API. The deep link is the only route found so far.

## Length limit

A URL that travels inside a notification body is capped at **256 characters** (the app truncates by bytes). Direct `openURL` handles 400+ characters fine, so the limit belongs to the notification payload, not to the deep link or the shortcut.

Measured 2026-12-01: a 463-character URL delivered via notification body arrived as exactly 256 characters, ending mid-escape (`%E5%9D` of `%E5%9D%8A`). The same URL opened directly from a shortcut worked.

Consequences for this skill: keep `text` a short trigger phrase (~16 Chinese characters) and store the detailed brief in the workspace memory. `push.ts` rejects anything longer than 256 and reports the remaining budget.

## Testing by hand

1. Build the URL (or take it from `push.ts --dry-run`).
2. Paste it into Safari's address bar, or schedule a notification with `delay: 5`.
3. Tap / open it. The target chat should show the message as a user turn.
