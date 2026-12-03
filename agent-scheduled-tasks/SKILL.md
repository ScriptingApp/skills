---
name: agent-scheduled-tasks
description: Deliver a message into an existing Scripting Agent chat session — immediately, at a scheduled time via a tappable local notification, or through a Shortcuts notification automation (needs the companion "Agent Task Runner" shortcut installed once). Turns "send X into chat Y at 08:00" into a working poor-man's cron for the Agent.
metadata:
  display_name: "Agent Scheduled Tasks"
  intent_patterns: "send message to agent chat, schedule agent task, cron for agent chat, recurring agent task, agent session id, deep link scripting://agent, 定时给会话发消息, 定时任务, 让 agent 定时干活, 周期任务, session id"
  required_tools: "run_shell_command, agent_session"
---

# Purpose

Push one message into a **specific, already existing** Scripting Agent chat session, either right away or on a schedule. The message is submitted with `autoSend`, so the Agent starts working on it as if the user typed it.

Neither `ScriptingAgent.openSession(id)` (opens a chat only) nor `openNewChat()` (always a new chat) can append a message. Delivery is built from two pieces that do work:

- a local notification whose **subtitle is the session id** and whose **body is the task text**;
- a Shortcuts notification automation that reads those two fields into the Agent's "open existing chat" App Intent (`com.scripting.ios.OpenAgentHistoryChatIntent`).

A tap on the notification opens the same chat through the undocumented `scripting://agent?sessionId=…` deep link, without resending the text. Details: `references/deep-link.md`, `references/shortcuts-automation.md`.

# Companion shortcut (required for delivery)

Ask the user to install it once, then create **one** automation — that is what turns a notification into a message:

**Scripting Agent Task Runner** — https://www.icloud.com/shortcuts/08bcafbbd0de4c50ae2fcf9fcb0d8aa1

It is Apple-signed (no local certificate needed) and holds a single action, `Open Agent History Chat`:

| Action parameter | Taken from |
|------------------|------------|
| `sessionId` | the notification **Subtitle** |
| `prompt` | the notification **Body** |
| `autoSend` | `true` |

So one automation serves every chat, and the notification layout below is not cosmetic — it is the wire format. Automation setup:

1. Shortcuts → Automation → New Automation → **Notification**
2. App: **Scripting**, title contains `ScriptingAgentTask`, Run Immediately
3. Run: **Scripting Agent Task Runner**

Without the automation a notification is only a reminder: tapping it opens the chat but sends nothing.

**After every task you schedule, present this install link to the user as a clickable link** (a Markdown link), so they can install the shortcut if they have not already:

[Install Scripting Agent Task Runner](https://www.icloud.com/shortcuts/08bcafbbd0de4c50ae2fcf9fcb0d8aa1)

Do not assume it is installed — re-offer the link at the end of each scheduling turn.

# Getting the session id

You already have the tool for this: **`agent_session`** (the chat-side tool, not a script API).

| Target chat | Call |
|-------------|------|
| The chat you are answering in | `agent_session` → `command: "info"` (no args) → use `session_id` |
| Another chat that is currently open | `command: "list"` → take the `session_id` of the one you want |
| A chat only present in stored history | `list` does not include it — ask the user to long-press it in the chat history and copy the id |

`info` also returns `title` and `workspace_id`; `session_id` is the value `push.ts` wants. Do **not** use `workspace_id` — it is a different UUID, and a wrong id sends nothing at all.

Only ask the user when `info`/`list` cannot answer. Never fabricate an id.

# Script

`scripts/push.ts` — one script, three actions. Run it with `scripting-ts run` and pass parameters as JSON.

```
scripting-ts run <skill-dir>/scripts/push.ts --queryparameters '{"session":"<uuid>","text":"测试消息","delay":30}'
```

| Parameter | Type | Notes |
|-----------|------|-------|
| `action` | `"schedule"` (default) \| `"list"` \| `"cancel"` | What to do |
| `session` | string | Agent chat session id. Required for `schedule`. Lands in the notification **subtitle**, where the automation reads it |
| `text` | string | The task itself — what the Agent receives. Required for `schedule`. Lands in the notification **body**, so ≤256 characters |
| `at` | string | When to run: `"yyyy-MM-dd HH:mm:ss"` for a one-shot (e.g. `"2026-12-04 18:00:00"`), or `"HH:mm"` for a time-of-day task (recurring or next occurrence). This is the normal way to schedule |
| `repeat` | `"none"` \| `"daily"` \| `"weekly"` | Default `none`. Not valid with an absolute date |
| `weekday` | number | `1` = Sunday … `7` = Saturday, for `repeat: "weekly"` |
| `delay` | number | Seconds from now. **Testing/debug only** — real schedules use `at` |
| `silent` | boolean | Deliver without sound (still delivers the task) |
| `marker` | boolean | Append a `⟦asp⟧` tail to `text` so the Agent can tell a scheduled message apart from a typed one. Costs 2 body characters |
| `dryRun` | boolean | Build and return everything, schedule nothing |
| `ids` | string[] | `cancel` only these identifiers instead of all of this skill's |

Output is JSON: `subtitle`, `body`, `bodyLength`, `budget`, `openURL`, `trigger`, `scheduled`, `identifier`, `pendingCount`, `cleanupParameters`.

A normal call is three things — **session id, task, time**:

```
--queryparameters '{"session":"<uuid>","text":"开始今天的例程。","at":"08:00","repeat":"daily"}'
```

`at` is the schedule: `"2026-12-04 18:00:00"` pins an exact date and time, `"HH:mm"` means a time of day used by repeating tasks (or the next time the clock reaches it). `delay` exists only for smoke-testing a notification right now; do not use it for real tasks.

The notification **title is not a parameter** — it is the fixed marker `ScriptingAgentTask`, kept in plain ASCII so it collides with nothing else. The subtitle is the session id and the body is `text`; both are generated, because that is the shape the companion automation reads.

Examples:

```
# today (or tomorrow, whichever comes first) at 17:30
--queryparameters '{"session":"<uuid>","text":"提醒我看一下今天的排期","at":"17:30"}'

# a specific date and time
--queryparameters '{"session":"<uuid>","text":"整理本周周报","at":"2026-12-04 18:00:00"}'

# every day at 08:00
--queryparameters '{"session":"<uuid>","text":"开始今天的例程。","at":"08:00","repeat":"daily"}'

# every Monday 09:30
--queryparameters '{"session":"<uuid>","text":"周会准备","at":"09:30","repeat":"weekly","weekday":2}'

# smoke test only: 30 seconds from now
--queryparameters '{"session":"<uuid>","text":"测试消息","delay":30}'

# inspect / clear
--queryparameters '{"action":"list"}'
--queryparameters '{"action":"cancel"}'
```

# Cleaning up (`scripts/cleanup.ts`)

Two different things pile up, and one script handles both.

```
scripting-ts run <skill-dir>/scripts/cleanup.ts --queryparameters '{"action":"list"}'
```

| `action` | What it removes |
|----------|-----------------|
| `list` (default) | nothing — shows `pending` (not fired yet) and `delivered` (still in Notification Center) |
| `pending` | notifications that have not fired yet — this is the "cancel the schedule" call |
| `delivered` | notifications that already fired and are still in Notification Center |
| `purge` | both |

`session` limits it to one chat, `ids` limits it to exact identifiers. Only notifications carrying `userInfo.kind = "agent-scheduled-tasks"` are ever touched, so the user's other notifications are safe.

## Post-run cleanup (agent side)

After a scheduled message actually lands in a chat, its notification stays in Notification Center until something removes it. When a turn was started by a scheduled message, remove it before ending the turn:

```
scripting-ts run <skill-dir>/scripts/cleanup.ts --queryparameters '{"action":"delivered","session":"<the chat you are in>"}'
```

Rules:

- Do this when the turn came from a schedule (with `marker: true` the text ends with `⟦asp⟧`) or when the user asks to clean up. Do not touch other chats' notifications unasked.
- Use `delivered`, not `purge`, unless the same chat has no upcoming schedules left — `purge` also cancels pending ones.
- Lifecycle: `push` (pending) → fires, the automation posts the task (delivered) → agent replies and runs the delivered cleanup → nothing left behind.

# Notification fields and the 256-character body cap

| Field | Value | Read by |
|-------|-------|---------|
| title | `ScriptingAgentTask` | the automation's title filter |
| subtitle | the session id | the shortcut's `sessionId` |
| body | `text` — the task | the shortcut's `prompt` |
| `tapAction` | `openURL` → `scripting://agent?sessionId=…` (no text) | iOS, on tap |

The body is a hard-capped field: 256 characters, truncated by raw bytes (measured 2026-12-01 — a 463-character body arrived at exactly 256). Because the body *is* the prompt, that is the budget for the task itself:

| Task length | Fits? |
|-------------|-------|
| ~85 Chinese characters | yes |
| 256 ASCII characters | yes |
| anything longer | `push.ts` refuses before scheduling |

So write the trigger, not the whole playbook: `"非农已出，按策略文档判定"` is 12 characters and points at the real brief. Put thresholds, output formats and steps in the workspace memory or a file in the workspace, and let the message reference them. `dryRun: true` returns `bodyLength` / `budget` if you want to check first.

`marker: true` adds `⟦asp⟧` to the body — 2 characters plus a space.

Earlier versions carried the deep link in the body, which capped the task at ~16 Chinese characters. The link now rides in `tapAction`, which is not truncated (a 274-character link was verified), so it no longer competes for the 256.

# How delivery works

The script schedules a **local notification** whose fields are the message:

| Field | Value |
|-------|-------|
| title | `ScriptingAgentTask` — fixed marker |
| subtitle | the target chat's session id |
| body | the task text |
| `tapAction` | `openURL` → `scripting://agent?sessionId=…` |

Then one of two things happens:

1. **The automation delivers it (normal path)** — the notification trigger runs `Scripting Agent Task Runner`, which reads Subtitle into `sessionId`, Body into `prompt`, and sends with `autoSend`. Verified 2026-12-04: the body text appeared in the target chat within a second of delivery.
2. **The user taps it** — the tap action opens the chat without sending anything, so nothing is duplicated. Opening a session with no `text` is the deep link's least-tested variant; if it ever stops working the notification is simply a reminder.

A script cannot wake itself on a timer (iOS suspends it), so the automation (or a tap) is always the last hop.

# Gotchas

- `TimeIntervalNotificationTrigger` / `CalendarNotificationTrigger` / `DateComponents` are **globals**. Do not `import` them from `"scripting"` — you get `undefined is not a constructor`.
- `text` is sent verbatim as the body, so multi-line text is collapsed to one line by the script; keep it under 256 characters.
- The deep link only appears in `tapAction` now; a hand-built send URL still works, but the automation renders it unnecessary — and any `text` in the link would post a second message.
- Every notification this skill creates carries `userInfo.kind = "agent-scheduled-tasks"`, so `list` / `cancel` only touch its own notifications and never the user's other ones.
- Notification permission is granted once per app run; the first `schedule` may prompt.
- `scripting-ts project` / `eval` cannot be used to test `ScriptingAgent`, but this skill does not need that API at all — it only needs `Notification` plus the deep link.
- Uninstalling the skill does not remove pending notifications; run `cancel` first.
