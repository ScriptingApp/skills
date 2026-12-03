# Shortcuts automation route (verified end to end)

Status: **verified on device 2026-12-04.** A notification scheduled by `push.ts` fired, the automation ran `Scripting Agent Task Runner`, and the notification body arrived in the target chat as a user message within a second — no tap.

## Pieces

| Piece | Value |
|-------|-------|
| Notification title | `ScriptingAgentTask` (ASCII marker; automation matches "title contains") |
| Subtitle | the target chat's **session id** |
| Body | the **task text** (the prompt) |
| Shortcut | `Scripting Agent Task Runner`: **one** action — `Open Agent History Chat` |
| Automation | Notification, app Scripting, title contains `ScriptingAgentTask`, Run Immediately |

The shortcut's parameters, read from its `.shortcut` plist:

| Action parameter | Source |
|------------------|--------|
| `sessionId` | Notification trigger output → **Subtitle** |
| `prompt` | Notification trigger output → **Body** |
| `autoSend` | `true` |

Both are `WFPropertyVariableAggrandizement` on the `WFNotificationTrigger` output, so the fields are read straight off the notification — no separate "get details of notification" action, and one shortcut serves every chat.

## Why the layout is the wire format

`push.ts` writes the session id into `subtitle` and the task into `body` for exactly this reason. Change the layout and the automation starts sending a session id as a prompt, or a prompt as a session id.

Because the body carries the prompt, the 256-character body cap applies to the task. Keep it a trigger phrase (`"非农已出，按策略文档判定"`, 12 characters) and keep the detailed brief in the workspace memory.

Verified: `push.ts --session B721… --text "再试一次-8M2：这条由通知 tapAction 的深链自动发送。" --delay 20` → the chat received that body text at delivery time, without a tap.

## Setup

1. Install **Scripting Agent Task Runner**: https://www.icloud.com/shortcuts/08bcafbbd0de4c50ae2fcf9fcb0d8aa1 (Apple-signed, `signingStatus: APPROVED`, ~2.5 KB).
2. Shortcuts → Automation → **New Automation** → **Notification** → app **Scripting**, title contains `ScriptingAgentTask`, Run Immediately.
3. Point it at `Scripting Agent Task Runner`.

The shortcut file carries a `WFNotificationTrigger` block itself; on iOS 26 the automation usually appears right after import, but confirm it exists before relying on a schedule.

## Dead end (do not retry)

`is.workflow.actions.properties.notification` ("get notification details") imports as **"未知操作 / Unknown Action"** on iOS 26. It is not needed: the trigger output already exposes the notification's properties as variables, which is how the shortcut reads Subtitle and Body.

## Related

- Tap route: `tapAction` opens `scripting://agent?sessionId=…` with no text, so tapping never duplicates the automation's message.
- Time-based route: same shortcut, trigger = Time of Day / Weekly instead of Notification.
- Older builds: the first version of this shortcut opened the body as a URL, which forced the deep link into the body (and capped the prompt at ~16 Chinese characters). Superseded by the layout above.
