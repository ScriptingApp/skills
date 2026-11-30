// Schedule / list / cancel local notifications whose tap opens a Scripting Agent chat
// and auto-sends a message into it (undocumented `scripting://agent` deep link).
//
// Run with:
//   scripting-ts run <skill>/scripts/push.ts --queryparameters '{"session":"<uuid>","text":"...","delay":30}'
//
// Parameters (all through Script.queryParameters, JSON):
//   action   "schedule" (default) | "list" | "cancel"
//   session  Agent chat session id (required for schedule)
//   text     message to send (required for schedule)
//   delay    seconds from now -> one-shot time-interval trigger
//   at       "yyyy-MM-dd HH:mm:ss" (one-shot) or "HH:mm" (recurring / next occurrence)
//   repeat   "none" (default) | "daily" | "weekly"  (weekly needs weekday)
//   weekday  1=Sunday ... 7=Saturday, used with repeat=weekly
//   subtitle task description, shown as the notification subtitle (display only)
//   silent   true to deliver without sound
//   marker   true to append a small "⟦asp⟧" tail to the text, so the Agent can
//            recognise a scheduled message and clean the delivered notification
//   dryRun   true to only build and return the URL
//   ids      array, cancel only these notification identifiers
//
// The title and body are intentionally NOT parameters: the title is the marker the
// Shortcuts automation matches, and the body IS the deep link the shortcut opens.
// Overriding either would silently break delivery.

import { Notification, Script } from "scripting"

const KIND = "agent-scheduled-tasks"
/**
 * The app truncates a notification body at 256 characters, cutting raw bytes, so a
 * longer deep link arrives malformed and silently does nothing. Measured 2026-12-01:
 * a 463-character body came back cut at exactly 256, mid-way through a %XX escape.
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
  subtitle?: string
  silent?: boolean
  marker?: boolean
  dryRun?: boolean
  ids?: string[]
}

function buildURL(session: string, text: string): string {
  return (
    "scripting://agent?sessionId=" +
    encodeURIComponent(session) +
    "&text=" +
    encodeURIComponent(text) +
    "&autoSend=true"
  )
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

  const text = p.marker === true ? rawText + "\n\n⟦asp⟧" : rawText

  const url = buildURL(session, text)
  const { trigger, desc } = makeTrigger(p)

  // Fail loudly instead of scheduling a link that will be truncated into garbage.
  if (url.length > MAX_BODY_CHARS) {
    const overhead = url.length - encodeURIComponent(text).length
    throw new Error(
      `notification body would be ${url.length} chars, but the app truncates it at ${MAX_BODY_CHARS} ` +
        `(the tap link would break). Overhead is ${overhead} chars, leaving ${MAX_BODY_CHARS - overhead} ` +
        `for text = roughly ${Math.floor((MAX_BODY_CHARS - overhead) / 9)} Chinese characters. ` +
        `Use a short trigger phrase and keep the detailed instructions in the workspace memory.`
    )
  }

  if (p.dryRun) {
    return {
      action,
      dryRun: true,
      session,
      text,
      url,
      urlLength: url.length,
      budget: MAX_BODY_CHARS - url.length,
      trigger: desc,
      scheduled: false,
    }
  }

  const ok = await Notification.schedule({
    title: TITLE_MARKER,
    subtitle: p.subtitle ? String(p.subtitle) : text.replace(/\s+/g, " ").slice(0, 40),
    body: url,
    silent: p.silent === true,
    trigger,
    threadIdentifier: "agent-scheduled-tasks",
    userInfo: { kind: KIND, session, text },
    tapAction: { type: "openURL", url },
  })

  const all = await Notification.getAllPendings()
  const mine = ourPendings(all)
  const latest = mine[mine.length - 1]

  return {
    action,
    session,
    text,
    url,
    urlLength: url.length,
    trigger: desc,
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
