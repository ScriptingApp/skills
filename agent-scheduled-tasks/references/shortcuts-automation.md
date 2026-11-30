# Shortcuts automation route (verified end to end)

Status: **verified on device 2026-12-01.** A notification scheduled by `push.ts` fired, the automation ran `Agent Task Runner`, and the exact text passed to `push.ts` appeared in the target chat as a user message.

## Pieces

| Piece | Value |
|-------|-------|
| Notification title | `ScriptingAgentTask` (ASCII marker; automation matches "title contains") |
| Subtitle | task description (`subtitle`), display only |
| Body | the ready deep link `scripting://agent?sessionId=…&text=…&autoSend=true` |
| Shortcut | `Agent Task Runner`: **one** action — Open URLs, input = Shortcut Input |
| Automation | Notification, app Scripting, title contains `ScriptingAgentTask`, Run Immediately |

## Why one action is enough

A notification automation passes the notification's **body** as Shortcut Input. Because `push.ts` puts the complete deep link there, the shortcut has nothing to parse: open the input, done. Everything (session, prompt, autoSend) rides in the URL, so a single shortcut and a single automation serve every task.

Verified: `push.ts --session B721… --text "动态链路测试-9F3C" --desc "动态链路测试" --delay 25` → 25 s later the chat received exactly `动态链路测试-9F3C`.

## Setup

1. Install **Agent Task Runner**: https://www.icloud.com/shortcuts/50f679da34534bfabdf8778a14c9cb68 (Apple-signed; by the author of this skill it was built from a locally signed file, the public link is re-signed by Apple).
2. Shortcuts → Automation → **New Automation** → **Notification** → app **Scripting**, title contains `ScriptingAgentTask`, Run Immediately.
3. Point it at `Agent Task Runner`.
4. Optionally delete the older static variant (`Agent 定时任务`) — it hardcodes one URL and the dynamic route replaces it.

The shortcut file also carries a `WFNotificationTrigger` block; on iOS 26 the automation appeared right after import, but confirm it exists before relying on it.

## Dead end (do not retry)

`is.workflow.actions.properties.notification` ("get notification details", property `Body`) imports as **"未知操作 / Unknown Action"** on iOS 26. It is not needed: the body already arrives as Shortcut Input.

## Related

- Manual route: tapping the notification itself uses its `tapAction` deep link; no automation required.
- Time-based route: same shortcut, trigger = Time of Day / Weekly instead of Notification.
