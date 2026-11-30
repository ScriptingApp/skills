// Inspect and clean up notifications created by this skill.
//
//   scripting-ts run <skill>/scripts/cleanup.ts --queryparameters '{"action":"list"}'
//   scripting-ts run <skill>/scripts/cleanup.ts --queryparameters '{"action":"pending","session":"<uuid>"}'
//   scripting-ts run <skill>/scripts/cleanup.ts --queryparameters '{"action":"delivered"}'
//   scripting-ts run <skill>/scripts/cleanup.ts --queryparameters '{"action":"purge","session":"<uuid>"}'
//
// Parameters:
//   action   "list" (default) | "pending" | "delivered" | "purge"
//            pending   -> cancel notifications that have not fired yet
//            delivered -> remove the ones already sitting in Notification Center
//            purge     -> both
//   session  only touch notifications scheduled for this Agent chat
//   ids      only touch these identifiers
//
// Only notifications carrying userInfo.kind = "agent-scheduled-tasks" are ever touched.

import { Notification, Script } from "scripting"

const KIND = "agent-scheduled-tasks"

type Params = {
  action?: "list" | "pending" | "delivered" | "purge"
  session?: string
  ids?: string[]
}

function kindOf(request: any): string | null {
  return request?.content?.userInfo?.kind ?? null
}

function sessionOf(request: any): string | null {
  return request?.content?.userInfo?.session ?? null
}

function summarizePending(item: any) {
  const trigger = item.trigger
  const out: any = {
    identifier: item.identifier,
    title: item.content?.title ?? "",
    subtitle: item.content?.subtitle ?? "",
    body: item.content?.body ?? "",
    session: sessionOf(item),
    text: item.content?.userInfo?.text ?? null,
  }
  if (trigger?.timeInterval != null) {
    out.trigger = { type: "timeInterval", seconds: trigger.timeInterval, repeats: trigger.repeats === true }
  } else if (trigger?.dateComponents) {
    const dc = trigger.dateComponents
    const picked: any = {}
    for (const key of ["year", "month", "day", "hour", "minute", "second", "weekday"]) {
      if (dc[key] != null) picked[key] = dc[key]
    }
    out.trigger = { type: trigger.repeats ? "calendarRepeating" : "calendar", repeats: trigger.repeats === true, dateComponents: picked }
  } else {
    out.trigger = null
  }
  return out
}

function summarizeDelivered(item: any) {
  return {
    identifier: item.request?.identifier ?? item.identifier ?? "",
    title: item.request?.content?.title ?? item.title ?? "",
    subtitle: item.request?.content?.subtitle ?? "",
    body: item.request?.content?.body ?? "",
    session: sessionOf(item.request),
    text: item.request?.content?.userInfo?.text ?? null,
    deliveredAt: item.date instanceof Date ? item.date.toISOString() : null,
  }
}

function matches(request: any, p: Params): boolean {
  if (p.ids && p.ids.length > 0) {
    return p.ids.includes(request?.identifier ?? "")
  }
  if (p.session) {
    return sessionOf(request) === p.session
  }
  return true
}

async function run() {
  const p: Params = (Script.queryParameters ?? {}) as Params
  const action = p.action ?? "list"

  const pendings = (await Notification.getAllPendings()).filter(item => kindOf(item) === KIND)
  const delivereds = (await Notification.getAllDelivereds()).filter(item => kindOf(item.request) === KIND)

  if (action === "list") {
    return {
      action,
      pendingCount: pendings.length,
      deliveredCount: delivereds.length,
      pending: pendings.map(summarizePending),
      delivered: delivereds.map(summarizeDelivered),
    }
  }

  const pendingTargets = action === "delivered" ? [] : pendings.filter(item => matches(item, p))
  const deliveredTargets = action === "pending" ? [] : delivereds.filter(item => matches(item.request, p))

  if (pendingTargets.length > 0) {
    await Notification.removePendings(pendingTargets.map(item => item.identifier))
  }
  const deliveredIds = deliveredTargets
    .map(item => item.request?.identifier ?? item.identifier)
    .filter((id): id is string => typeof id === "string" && id.length > 0)
  if (deliveredIds.length > 0) {
    await Notification.removeDelivereds(deliveredIds)
  }

  return {
    action,
    pendingRemoved: pendingTargets.map(item => item.identifier),
    deliveredRemoved: deliveredIds,
  }
}

run().then(
  result => Script.exit(result),
  error => Script.exit({ error: String(error), message: error instanceof Error ? error.message : String(error) })
)
