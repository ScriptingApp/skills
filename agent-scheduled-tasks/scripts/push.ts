// Schedule / list / cancel local notifications that deliver a task into a Scripting
// Agent chat (undocumented `scripting://agent` deep link).
//
// Run with:
//   scripting-ts run <skill>/scripts/push.ts --queryparameters '{"session":"<uuid>","text":"...","at":"2026-12-04 08:00:00"}'
//
// Parameters (all through Script.queryParameters, JSON):
//   action    "schedule" (default) | "list" | "cancel"
//   session   Agent chat session id (required for schedule) — shown as the notification subtitle
//   text      the task itself (required for schedule) — shown as the notification body
//   at        "yyyy-MM-dd HH:mm:ss" (one-shot) or "HH:mm" (recurring / next occurrence)
//   repeat    "none" (default) | "daily" | "weekly"  (weekly needs weekday)
//   weekday   1=Sunday ... 7=Saturday, used with repeat=weekly
//   delay     seconds from now -> one-shot time-interval trigger (testing only)
//   silent    true to deliver without sound
//   marker    true to append a small "⟦asp⟧" tail to the text, so the Agent can
//             recognise a scheduled message and clean the delivered notification
//   dryRun    true to build the result without scheduling anything
//   ids       array, cancel only these notification identifiers
//
// Layout:
//   subtitle = session id, body = text, tapAction.openURL = the chat without text.
//   A Shortcuts notification automation receives the body and sends it into the chat,
//   so the body IS the prompt — verified 2026-12-03. The tap action only opens the
//   chat, because sending from both paths would post the task twice.
//
// The title is not a parameter: it is the fixed marker the automation matches.

import { Notification, Script } from "scripting"

const KIND = "agent-scheduled-tasks"
/**
 * The app truncates a notification body at 256 characters, cutting raw bytes. The body
 * is the prompt here, so anything longer would arrive clipped mid-sentence.
 * Measured 2026-12-01: a 463-character body came back cut at exactly 256.
 */
const MAX_BODY_CHARS = 256
/** Default notification title: an automation matches on this string. Kept in plain ASCII to avoid collisions with other Scripting notifications. */
const TITLE_MARKER = "ScriptingAgentTask"

type Params = {
  action?: "schedule" | "list" | "cancel"
  session?: string
  text?: string
  delay?: number
  at?: string
  repeat?: "none" | "daily" | "weekly"
  weekday?: number
  silent?: boolean
  marker?: boolean
  dryRun?: boolean
  ids?: string[]
}

/** Collapse whitespace: a notification body is one line, and the automation forwards it verbatim. */
function oneLine(value: unknown): string {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
}

/** Open the chat without adding a message — the tap action, so it never duplicates the automation. */
function buildOpenURL(session: string): string {
  return "scripting://agent?sessionId=" + encodeURIComponent(session)
}

function makeTrigger(p: Params): { trigger: any; desc: Record<string, any> } {
  if (p.delay != null) {
    const seconds = Math.max(1, Math.round(Number(p.delay)))
    return {
      trigger: new TimeIntervalNotificationTrigger({ timeInterval: seconds, repeats: false }),
      desc: { type: "timeInterval", seconds },
    }
  }

  const at = String(p.at ?? "").trim()
  if (!at) throw new Error('provide at ("yyyy-MM-dd HH:mm:ss", or "HH:mm" for a recurring task)')

  // Absolute date + time, standard form: "2026-12-04 18:00:00" (seconds optional).
  // Hyphen-separated times ("18-00-00") are still accepted for tolerance.
  const full = at.match(/^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2})[-:](\d{2})(?:[-:](\d{2}))?$/)
  if (full) {
    const [, y, mo, d, h, mi, ss] = full
    if (p.repeat && p.repeat !== "none") {
      throw new Error("repeat is not supported together with an absolute date")
    }
    const dc = new DateComponents()
    dc.year = Number(y)
    dc.month = Number(mo)
    dc.day = Number(d)
    dc.hour = Number(h)
    dc.minute = Number(mi)
    dc.second = ss == null ? 0 : Number(ss)
    return {
      trigger: new CalendarNotificationTrigger({ dateMatching: dc, repeats: false }),
      desc: { type: "date", at: `${y}-${mo}-${d} ${h}:${mi}:${ss ?? "00"}` },
    }
  }

  // Time of day for recurring / next-occurrence tasks: "08:00" ("08-00" also accepted).
  const time = at.match(/^(\d{1,2})[-:](\d{2})$/)
  if (!time) throw new Error('cannot parse at: ' + at + ' (expected "yyyy-MM-dd HH:mm:ss" or "HH:mm")')
  const hour = Number(time[1])
  const minute = Number(time[2])
  if (hour > 23 || minute > 59) throw new Error("invalid time: " + at)

  const repeat = p.repeat ?? "none"
  const dc = new DateComponents()
  dc.hour = hour
  dc.minute = minute

  if (repeat === "weekly") {
    const weekday = Number(p.weekday ?? 1)
    if (weekday < 1 || weekday > 7) throw new Error("weekday must be 1 (Sunday) ... 7 (Saturday)")
    dc.weekday = weekday
    return {
      trigger: new CalendarNotificationTrigger({ dateMatching: dc, repeats: true }),
      desc: { type: "weekly", weekday, hour, minute },
    }
  }
  if (repeat === "daily") {
    return {
      trigger: new CalendarNotificationTrigger({ dateMatching: dc, repeats: true }),
      desc: { type: "daily", hour, minute },
    }
  }
  if (repeat === "none") {
    return {
      trigger: new CalendarNotificationTrigger({ dateMatching: dc, repeats: false }),
      desc: { type: "nextMatch", hour, minute },
    }
  }
  throw new Error("unknown repeat: " + repeat)
}

function summarizeTrigger(trigger: any): any {
  if (!trigger) return null
  const out: any = {}
  if (trigger.timeInterval != null) {
    out.type = "timeInterval"
    out.seconds = trigger.timeInterval
    out.repeats = trigger.repeats
  }
  if (trigger.dateComponents) {
    const dc = trigger.dateComponents
    const picked: any = {}
    for (const key of ["year", "month", "day", "hour", "minute", "weekday"]) {
      if (dc[key] != null) picked[key] = dc[key]
    }
    out.type = trigger.repeats ? "calendarRepeating" : "calendar"
    out.dateComponents = picked
    out.repeats = trigger.repeats
  }
  return out
}

function ourPendings(all: any[]): any[] {
  return all.filter(item => item?.content?.userInfo?.kind === KIND)
}

async function run() {
  const p: Params = (Script.queryParameters ?? {}) as Params
  const action = p.action ?? "schedule"

  if (action === "list") {
    const all = await Notification.getAllPendings()
    const mine = ourPendings(all)
    return {
      action,
      count: mine.length,
      notifications: mine.map(item => ({
        identifier: item.identifier,
        title: item.content?.title ?? "",
        subtitle: item.content?.subtitle ?? "",
        body: item.content?.body ?? "",
        session: item.content?.userInfo?.session ?? null,
        text: item.content?.userInfo?.text ?? null,
        trigger: summarizeTrigger(item.trigger),
      })),
    }
  }

  if (action === "cancel") {
    const all = await Notification.getAllPendings()
    const mine = ourPendings(all)
    const wanted = p.ids && p.ids.length > 0 ? mine.filter(item => p.ids!.includes(item.identifier)) : mine
    if (wanted.length > 0) {
      await Notification.removePendings(wanted.map(item => item.identifier))
    }
    return { action, removed: wanted.map(item => item.identifier) }
  }

  const session = String(p.session ?? "").trim()
  const rawText = String(p.text ?? "").trim()
  if (!session) throw new Error("session is required (Agent chat session id)")
  if (!rawText) throw new Error("text is required")

  const text = oneLine(p.marker === true ? rawText + " ⟦asp⟧" : rawText)
  const { trigger, desc } = makeTrigger(p)

  const subtitle = session
  const body = text

  // Fail loudly: the body is the prompt, and the app cuts it at 256 characters.
  if (body.length > MAX_BODY_CHARS) {
    throw new Error(
      `text would be ${body.length} characters, but the app truncates a notification body at ` +
        `${MAX_BODY_CHARS}. Shorten it to ${MAX_BODY_CHARS} characters or fewer (roughly ` +
        `${Math.floor(MAX_BODY_CHARS / 9)} Chinese characters, or ${MAX_BODY_CHARS} ASCII), ` +
        `and put the long instructions in the workspace memory instead.`
    )
  }

  const openURL = buildOpenURL(session)
  const summary = {
    session,
    text,
    subtitle,
    body,
    bodyLength: body.length,
    budget: MAX_BODY_CHARS - body.length,
    openURL,
    trigger: desc,
  }

  if (p.dryRun) return { action, dryRun: true, ...summary, scheduled: false }

  const ok = await Notification.schedule({
    title: TITLE_MARKER,
    subtitle,
    body,
    silent: p.silent === true,
    trigger,
    threadIdentifier: "agent-scheduled-tasks",
    userInfo: { kind: KIND, session, text },
    tapAction: { type: "openURL", url: openURL },
  })

  const all = await Notification.getAllPendings()
  const mine = ourPendings(all)
  const latest = mine[mine.length - 1]

  return {
    action,
    ...summary,
    scheduled: ok,
    identifier: latest?.identifier ?? null,
    pendingCount: mine.length,
    // Hand these to cleanup.ts once the message has actually been delivered.
    cleanupParameters: { action: "delivered", session },
  }
}

run().then(
  result => Script.exit(result),
  error => Script.exit({ error: String(error), message: error instanceof Error ? error.message : String(error) })
)
