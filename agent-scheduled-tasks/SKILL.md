---
name: agent-scheduled-tasks
description: Deliver a message into an existing Scripting Agent chat session — immediately, at a scheduled time via a tappable local notification, or fully automatically through a Shortcuts automation (needs the companion "Agent Task Runner" shortcut installed once). Turns "send X into chat Y at 08:00" into a working poor-man's cron for the Agent.
metadata:
  display_name: "Agent Scheduled Tasks"
  intent_patterns: "send message to agent chat, schedule agent task, cron for agent chat, recurring agent task, agent session id, deep link scripting://agent, 定时给会话发消息, 定时任务, 让 agent 定时干活, 周期任务, session id"
  required_tools: "run_shell_command"
---

# Purpose

Push one message into a **specific, already existing** Scripting Agent chat session, either right away or on a schedule. The message is submitted with `autoSend`, so the Agent starts working on it as if the user typed it.

The Agent API cannot do this on its own: `ScriptingAgent.openSession(id)` only opens a chat, and `openNewChat()` always creates a new one. The working path is an **undocumented deep link** handled by the app itself:

```
scripting://agent?sessionId=<uuid>&text=<percent-encoded>&autoSend=true
```

Verified end to end on 2026-12-01 (notification tap → message appeared in the target session). Details and the still-unverified variants: `references/deep-link.md`.

# Companion shortcut (install once, only needed for no-tap delivery)

Ask the user to install this before promising an automatic schedule:

**Agent Task Runner** — https://www.icloud.com/shortcuts/50f679da34534bfabdf8778a14c9cb68

It is Apple-signed (no local certificate needed) and has a single action: Open URLs with Shortcut Input. After installing, the user creates **one** automation:

1. Shortcuts → Automation → New Automation → **Notification**
2. App: **Scripting**, title contains `ScriptingAgentTask`, Run Immediately
3. Run: **Agent Task Runner**

With that in place, `push.ts` schedules and the automation delivers — no tap, and every task is defined purely by the script call. Without it, delivery still works but requires the user to tap the notification (its `tapAction` is the same deep link).

Verify with the user once (a `delay: 25` notification carrying a distinctive text) before relying on the schedule.

# Getting the session id

Ask the user for it — do not guess or fabricate ids.

1. User opens the Agent chat history list.
2. Long-press the target conversation → copy its id.
3. The id is a UUID (`8-4-4-4-12`, e.g. `B7215D3F-05B1-4D73-BEE2-DED6C3AEA5C8`).

If no id is provided, stop and ask. A wrong id silently sends nothing.

# Script

`scripts/push.ts` — one script, three actions. Run it with `scripting-ts run` and pass parameters as JSON.

```
scripting-ts run <skill-dir>/scripts/push.ts --queryparameters '{"session":"<uuid>","text":"...","delay":30}'
```

| Parameter | Type | Notes |
|-----------|------|-------|
| `action` | `"schedule"` (default) \| `"list"` \| `"cancel"` | What to do |
| `session` | string | Agent chat session id. Required for `schedule` |
| `text` | string | Message to send. Required for `schedule` |
| `delay` | number | Seconds from now. **Testing/debug only** — real schedules use `at` |
| `at` | string | When to run: `"yyyy-MM-dd HH:mm:ss"` for a one-shot (e.g. `"2026-12-04 18:00:00"`), or `"HH:mm"` for a time-of-day task (recurring or next occurrence). This is the normal way to schedule |
| `repeat` | `"none"` \| `"daily"` \| `"weekly"` | Default `none`. Not valid with an absolute date |
| `weekday` | number | `1` = Sunday … `7` = Saturday, for `repeat: "weekly"` |
| `subtitle` | string | Task description, shown as the notification subtitle. Display only; defaults to the first 40 characters of `text` |
| `silent` | boolean | Deliver without sound (still tappable) |
| `marker` | boolean | Append a `⟦asp⟧` tail to the text so the Agent can tell a scheduled message apart from a typed one. Costs 27 of the 256 body characters |
| `dryRun` | boolean | Build and return the URL, schedule nothing |
| `ids` | string[] | `cancel` only these identifiers instead of all of this skill's |

Output is JSON: `url`, `urlLength`, `budget`, `trigger`, `scheduled`, `identifier`, `pendingCount`, `cleanupParameters`.

A normal call is just four things — **session id, task description (subtitle), prompt, time**:

```
--queryparameters '{"session":"<uuid>","subtitle":"每日例程","text":"开始今天的例程。","at":"08:00","repeat":"daily"}'
```

`at` is the schedule: `"2026-12-04 18:00:00"` pins an exact date and time, `"HH:mm"` means a time of day used by repeating tasks (or the next time the clock reaches it). `delay` exists only for smoke-testing a notification right now; do not use it for real tasks.

The notification **title and body are not parameters** — they are generated: the title is the fixed marker the shortcut automation matches, the body is the deep link the shortcut opens. Overriding either would silently break delivery, so the script ignores them.

Examples:

```
# today (or tomorrow, whichever comes first) at 17:30
--queryparameters '{"session":"<uuid>","subtitle":"看一下排期","text":"提醒我看一下今天的排期","at":"17:30"}'

# a specific date and time
--queryparameters '{"session":"<uuid>","subtitle":"周报","text":"整理本周周报","at":"2026-12-04 18:00:00"}'

# every day at 08:00
--queryparameters '{"session":"<uuid>","subtitle":"每日例程","text":"开始今天的例程","at":"08:00","repeat":"daily"}'

# every Monday 09:30
--queryparameters '{"session":"<uuid>","subtitle":"周会准备","text":"周会准备","at":"09:30","repeat":"weekly","weekday":2}'

# smoke test only: 30 seconds from now
--queryparameters '{"session":"<uuid>","subtitle":"链路测试","text":"测试消息","delay":30}'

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
- Lifecycle: `push` (pending) → fires and is tapped (delivered) → agent replies and runs the delivered cleanup → nothing left behind.

# The 256-character body limit (hard)

The app stores a notification body in a field capped at **256 characters** and truncates by raw bytes. A longer deep link ends in the middle of a `%XX` escape, so tapping it silently does nothing. Measured 2026-12-01: a 463-character link was cut to exactly 256 characters, ending at `%E5%9D` (half of `%E5%9D%8A`).

Budget for one chat with `autoSend`:

| Part | Chars |
|------|-------|
| `scripting://agent?sessionId=<uuid>&text=` | ~70 |
| `&autoSend=true` | 15 |
| optional `⟦asp⟧` marker + newlines | 27 |
| **left for `text`** | **~170 without marker, ~144 with** |

A Chinese character costs 9 chars once percent-encoded, ASCII 1. So the practical ceiling is **~16 Chinese characters** (19 without the marker).

## `text` is a trigger phrase, not an instruction

Keep the prompt short and make it point at the real brief:

- Put the detailed instructions in the workspace memory (or a file in the workspace), and say so in the trigger: `"非农已出，按策略文档判定"` — 192 chars total, 64 to spare.
- Do **not** pack thresholds, positions and output formats into `text`: a 40-character brief is already 687 chars and is rejected.
- `push.ts` refuses anything above 256 and reports the leftover budget. Run with `dryRun: true` first: the result carries `urlLength` and `budget`.
- `marker: true` costs 27 of those characters. Only turn it on when the budget allows; `cleanup` can target notifications by session without it.

# How delivery works

The script schedules a **local notification** that carries everything in its own fields, and whose `tapAction` is the same deep link:

| Field | Value |
|-------|-------|
| title | `ScriptingAgentTask` — fixed marker the automation matches |
| subtitle | a short task description (`desc`, defaults to the first 40 chars of the text) |
| body | the ready deep link: `scripting://agent?sessionId=…&text=…&autoSend=true` |
| `tapAction` | `openURL` → `scripting://agent?sessionId=…&text=…&autoSend=true` |

Two ways to consume it:

1. **Tap it** — the deep link fires and the message lands in the chat.
2. **Let a Shortcuts automation read it** — verified working: a notification automation on the Scripting app passes the notification **body** to the shortcut as Shortcut Input, and `Agent Task Runner` simply opens it. No tap needed, and every task is defined purely by what `push.ts` scheduled. Recipe: `references/shortcuts-automation.md`.

A script cannot wake itself on a timer (iOS suspends it), so one of those two is always the last hop.

# Gotchas

- `TimeIntervalNotificationTrigger` / `CalendarNotificationTrigger` / `DateComponents` are **globals**. Do not `import` them from `"scripting"` — you get `undefined is not a constructor`.
- `text` must be percent-encoded; the script does it. Hand-built URLs must too, or the message gets truncated at the first `&` or space.
- Values coming back from a URL are always strings; `autoSend=true` is a literal in the URL, not a boolean prop.
- Every notification this skill creates carries `userInfo.kind = "agent-scheduled-tasks"`, so `list` / `cancel` only touch its own notifications and never the user's other ones.
- Notification permission is granted once per app run; the first `schedule` may prompt.
- `scripting-ts project` / `eval` cannot be used to test `ScriptingAgent`, but this skill does not need that API at all — it only needs `Notification` plus the deep link.
- Uninstalling the skill does not remove pending notifications; run `cancel` first.
