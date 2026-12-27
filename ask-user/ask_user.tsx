import { Button, Text, TextField, VStack, HStack, Spacer, useAgentResponse, useState } from "scripting"

export type OptionSpec = string | { id: string; label: string; description?: string; emoji?: string }

/** 一道题的配置。仅在 questions 数组中使用。 */
export type AskUserQuestion = {
  id?: string
  question: string
  description?: string
  options?: OptionSpec[]
  mode?: "single" | "multiple"
  allowCustom?: boolean
  customPlaceholder?: string
  defaultSelected?: string[]
  minSelections?: number
  maxSelections?: number
  required?: boolean
}

export type AskUserProps = {
  question?: string
  description?: string
  options?: OptionSpec[]
  mode?: "single" | "multiple"
  allowCustom?: boolean
  customPlaceholder?: string
  defaultSelected?: string[]
  minSelections?: number
  maxSelections?: number
  mailbox?: string
  submitLabel?: string
  /** 非空时进入多问题模式；question / description 作为整张卡片的标题与副标题。 */
  questions?: AskUserQuestion[]
}

type Choice = { id: string; label: string; description: string; emoji: string }
type Config = {
  key: string
  id: string
  autoId: boolean
  question: string
  description: string
  items: Choice[]
  single: boolean
  allowCustom: boolean
  customPlaceholder: string
  min: number
  max: number
  required: boolean
  defaultSelected: string[]
  configError: string
}
type LiveState = { selected: string[]; customEnabled: boolean; text: string }
type Answer = { selectedIds: string[]; customActive: boolean; text: string }
type Evaluation = { config: Config; live: LiveState; chosen: string[]; custom: string; count: number; error: string }

const accent = { light: "#38704F", dark: "#A2D9B5" } as const
const normal = { light: "#FFFFFF", dark: "#242E27" } as const
const soft = { light: "#F6F8F5", dark: "#1E2721" } as const
const active = { light: "#DEEDDF", dark: "#2A4935" } as const
const titleColor = { light: "#18251C", dark: "#F0F5F1" } as const
const subColor = { light: "#58665C", dark: "#AFBDB3" } as const

function toInt(value: unknown, fallback: number): number {
  const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN
  return Number.isFinite(parsed) ? Math.floor(parsed) : fallback
}

function normalize(raw: AskUserQuestion | null | undefined, index: number, withIndex: boolean): Config {
  const spec: AskUserQuestion = raw && typeof raw === "object" ? raw : { question: "" }
  const rawOptions: unknown[] = Array.isArray(spec.options) ? spec.options : []
  const items: Choice[] = []
  let badOption = false
  for (const option of rawOptions) {
    if (typeof option === "string") { items.push({ id: option, label: option, description: "", emoji: "" }); continue }
    if (!option || typeof option !== "object") { badOption = true; continue }
    const record = option as { id?: unknown; label?: unknown; description?: unknown; emoji?: unknown }
    if (typeof record.id !== "string" || typeof record.label !== "string") { badOption = true; continue }
    items.push({
      id: record.id,
      label: record.label,
      description: typeof record.description === "string" ? record.description : "",
      emoji: typeof record.emoji === "string" ? record.emoji : "",
    })
  }
  const question = typeof spec.question === "string" ? spec.question : ""
  const single = (typeof spec.mode === "string" ? spec.mode.toLowerCase() : "single") !== "multiple"
  const required = spec.required !== false
  const allowCustom = spec.allowCustom === true
  const min = Math.max(0, toInt(spec.minSelections, required ? 1 : 0))
  const max = single ? 1 : spec.maxSelections === undefined || spec.maxSelections === null ? Infinity : Math.max(1, toInt(spec.maxSelections, 1))
  const label = withIndex ? `第 ${index + 1} 题：` : ""
  const uniqueIds = new Set(items.map(o => o.id))
  const defaults = Array.isArray(spec.defaultSelected) ? spec.defaultSelected : []
  const capacity = items.length + (allowCustom ? 1 : 0)
  const configError = badOption ? `${label}选项格式无效。`
    : !question.trim() ? `${label}请提供问题。`
    : uniqueIds.size !== items.length ? `${label}选项 ID 不能重复。`
    : items.some(o => !o.id.trim() || !o.label.trim()) ? `${label}选项 ID 和标题不能为空。`
    : min > max ? `${label}最少选择数不能大于最多选择数。`
    : items.length === 0 && !allowCustom ? `${label}请提供选项，或开放自定义答案。`
    : min > capacity ? `${label}最少选择数超过可选答案数量。`
    : ""
  return {
    key: `#${index}`,
    id: typeof spec.id === "string" ? spec.id.trim() || `q${index + 1}` : `q${index + 1}`,
    autoId: !(typeof spec.id === "string" && spec.id.trim()),
    question,
    description: typeof spec.description === "string" ? spec.description : "",
    items,
    single,
    allowCustom,
    customPlaceholder: typeof spec.customPlaceholder === "string" && spec.customPlaceholder.trim() ? spec.customPlaceholder : "输入你的答案",
    min,
    max,
    required,
    defaultSelected: defaults.filter((id): id is string => typeof id === "string").filter((id, i, arr) => items.some(o => o.id === id) && arr.indexOf(id) === i).slice(0, max),
    configError,
  }
}

/** Based on rich-message-content/examples/ask_user.tsx. Only explicit user actions send replies. */
export default function AskUser({
  question, description, options = [], mode = "single", allowCustom = false,
  customPlaceholder = "输入你的答案", defaultSelected = [], minSelections = 1,
  maxSelections, submitLabel, questions, mailbox,
}: AskUserProps) {
  const multi = Array.isArray(questions) && questions.length > 0
  const badQuestions = questions !== undefined && questions !== null && !Array.isArray(questions)
  const specs: Array<AskUserQuestion | null | undefined> = multi
    ? (questions as Array<AskUserQuestion | null | undefined>)
    : [{ question: question ?? "", description, options, mode, allowCustom, customPlaceholder, defaultSelected, minSelections, maxSelections }]
  const configs = specs.map((spec, index) => normalize(spec, index, multi))
  const explicitIds = new Set<string>()
  for (const config of configs) if (!config.autoId) explicitIds.add(config.id)
  const takenIds = new Set<string>(explicitIds)
  let autoSeq = 0
  for (const config of configs) {
    if (!config.autoId) continue
    let candidate = `q${++autoSeq}`
    while (takenIds.has(candidate)) candidate = `q${++autoSeq}`
    config.id = candidate
    takenIds.add(candidate)
  }
  const duplicateIds = new Set<string>()
  const seen = new Set<string>()
  for (const config of configs) {
    if (seen.has(config.id)) duplicateIds.add(config.id)
    seen.add(config.id)
  }
  for (const config of configs) {
    if (duplicateIds.has(config.id)) config.configError = config.configError || `问题 ID「${config.id}」不能重复。`
  }
  if (badQuestions) configs[0].configError = configs[0].configError || "questions 必须是数组。"
  if (!multi && Array.isArray(questions) && questions.length === 0 && !configs[0].question.trim()) {
    configs[0].configError = "questions 为空数组，请直接提供 question 或至少一道题。"
  }

  const { response, responseState } = useAgentResponse()
  const [saved, setSaved] = useState(false)
  const quiet = mailbox !== undefined
  const status = quiet ? (saved ? "sent" : "idle") : responseState.status
  const locked = status !== "idle" && status !== "unavailable"

  // Indent continuation lines so pasted text cannot create another answer or question.
  function indent(text: string) { return text.replace(/\n/g, "\n  ") }
  function heading(config: Config, i: number) {
    return (multi ? `${i + 1}. ` : "") + indent(config.question)
  }
  function optionName(config: Config, item: Choice) {
    const duplicate = config.items.some(o => o !== item && o.label === item.label)
    return indent(duplicate ? `${item.label}（选项 ${config.items.indexOf(item) + 1}）` : item.label)
  }

  const messageTitle = multi && typeof question === "string" && question.trim() ? indent(question.trim()) : "我的答案"
  const messageHeader = multi ? `📋 ${messageTitle} · 共 ${configs.length} 题\n\n` : ""

  function initialLiveState(): Record<string, LiveState> {
    const initial: Record<string, LiveState> = {}
    let restored: Record<string, { selectedIds: string[]; customAnswer: string | null }> = {}
    const raw = quiet ? "" : responseState.value || ""
    const value = raw.startsWith(messageHeader) ? raw.slice(messageHeader.length) : raw
    if (value.startsWith(heading(configs[0], 0) + "\n")) {
      const blocks = value.split("\n\n")
      configs.forEach((config, i) => {
        const prefix = heading(config, i) + "\n"
        if (!blocks[i]?.startsWith(prefix)) return
        const saved: { selectedIds: string[]; customAnswer: string | null } = { selectedIds: [], customAnswer: null }
        for (const line of blocks[i].slice(prefix.length).split(/\n(?!  )/)) {
          if (line.startsWith("→ ") || line.startsWith("✓ ")) {
            const item = config.items.find(o => optionName(config, o) === line.slice(2))
            if (item) saved.selectedIds.push(item.id)
          } else if (line.startsWith("✎ ")) saved.customAnswer = line.slice(2).replace(/\n  /g, "\n")
        }
        restored[config.key] = saved
      })
    } else if (value) try {
      const parsed = JSON.parse(value)
      if (multi && parsed && Array.isArray(parsed.questions)) {
        parsed.questions.forEach((item: unknown, index: number) => {
          const config = configs[index]
          if (!config || !item || typeof item !== "object") return
          const record = item as Record<string, unknown>
          restored[config.key] = {
            selectedIds: Array.isArray(record.selectedIds)
              ? (record.selectedIds as unknown[]).filter((x): x is string => typeof x === "string")
              : [],
            customAnswer: typeof record.customAnswer === "string" ? record.customAnswer : null,
          }
        })
      } else if (!multi && parsed && Array.isArray(parsed.selectedIds) && (parsed.selectedIds as unknown[]).every(x => typeof x === "string")) {
        restored[configs[0].key] = {
          selectedIds: parsed.selectedIds as string[],
          customAnswer: typeof parsed.customAnswer === "string" ? parsed.customAnswer : null,
        }
      }
    } catch {}
    for (const config of configs) {
      const saved = restored[config.key]
      initial[config.key] = saved
        ? { selected: saved.selectedIds.filter(id => config.items.some(o => o.id === id)).slice(0, config.max), customEnabled: saved.customAnswer !== null, text: saved.customAnswer ?? "" }
        : { selected: config.defaultSelected, customEnabled: false, text: "" }
    }
    return initial
  }

  const [live, setLive] = useState<Record<string, LiveState>>(initialLiveState())
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState("")
  const [review, setReview] = useState(false)
  const [busy, setBusy] = useState(false)

  function liveOf(config: Config): LiveState {
    return live[config.key] ?? { selected: config.defaultSelected, customEnabled: false, text: "" }
  }
  function update(config: Config, patch: Partial<LiveState>) {
    setLive(current => ({ ...current, [config.key]: { ...(current[config.key] ?? { selected: config.defaultSelected, customEnabled: false, text: "" }), ...patch } }))
  }
  function setQuestionError(key: string, message: string) {
    setErrors(current => ({ ...current, [key]: message }))
  }

  const evaluations: Evaluation[] = configs.map(config => {
    const state = liveOf(config)
    const chosen = state.selected.filter((id, i, arr) => config.items.some(o => o.id === id) && arr.indexOf(id) === i)
    const custom = state.customEnabled ? state.text.trim() : ""
    const count = chosen.length + (custom ? 1 : 0)
    const error = config.configError
      || (state.customEnabled && !state.text.trim() && config.min > 0 ? "请填写自定义答案，或取消自定义选项。" : "")
      || (count < config.min ? (config.min === 1 ? "请选择一个答案。" : `请至少提供 ${config.min} 个答案。`) : "")
      || (count > config.max ? `最多选择 ${config.max} 个答案。` : "")
    return { config, live: state, chosen, custom, count, error }
  })
  const invalid = evaluations.find(e => e.error)
  const answered = evaluations.filter(e => e.count > 0 && !e.error).length
  const totalCount = evaluations.reduce((sum, e) => sum + e.count, 0)

  function toggle(config: Config, id: string) {
    if (locked) return
    setQuestionError(config.key, "")
    const state = liveOf(config)
    if (config.single) { update(config, { selected: [id], customEnabled: false }); return }
    if (state.selected.includes(id)) update(config, { selected: state.selected.filter(x => x !== id) })
    else if (state.selected.length + (state.customEnabled ? 1 : 0) < config.max) update(config, { selected: [...state.selected, id] })
    else setQuestionError(config.key, `最多选择 ${config.max} 项（自定义答案也计为一项）。`)
  }
  function toggleCustom(config: Config) {
    if (locked) return
    setQuestionError(config.key, "")
    const state = liveOf(config)
    if (state.customEnabled) { update(config, { customEnabled: false }); return }
    if (config.single) update(config, { selected: [], customEnabled: true })
    else if (state.selected.length < config.max) update(config, { customEnabled: true })
    else setQuestionError(config.key, `最多选择 ${config.max} 项，请先取消一项。`)
  }

  async function submit() {
    if (status !== "idle" || invalid || busy || !review) return
    setBusy(true)
    setError("")
    const blocks = evaluations.map(({ config, chosen, custom }, i) => {
      const lines = [heading(config, i)]
      for (const id of chosen) {
        const item = config.items.find(o => o.id === id)!
        lines.push((quiet ? "→ " : "✓ ") + optionName(config, item))
      }
      if (custom) lines.push("✎ " + indent(custom))
      if (lines.length === 1) lines.push("— 已跳过")
      return lines.join("\n")
    })
    try {
      const text = blocks.join("\n\n")
      if (quiet) {
        if (typeof mailbox !== "string" || !/^\/[^\n]*\/scripting-agent\/workspace\/[^/]+\/\.ask-user-[0-9a-f]{32}$/.test(mailbox) || /\/\.{1,2}\//.test(mailbox)) throw new Error("静默通道无效，请重新提问。")
        const data = JSON.stringify({ id: mailbox.split("/").pop(), text })
        if (encodeURIComponent(data).replace(/%[0-9A-F]{2}/g, "x").length > 65536) throw new Error("答案超过 64 KiB，请缩短后提交。")
        if (!await FileManager.exists(mailbox + "/open") || await FileManager.exists(mailbox + "/answer")) throw new Error("这张卡片已提交或已过期，请重新提问。")
        await FileManager.writeAsString(mailbox + "/answer", data)
        setSaved(true)
      } else {
        await response(messageHeader + text)
      }
    } catch (e) {
      setReview(false)
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  function questionHeader(config: Config, index: number) {
    const kind = config.items.length === 0 && config.allowCustom ? "文本" : config.single ? "单选" : "多选"
    const tags = `${multi ? `第 ${index + 1} 题 · ` : ""}${kind}${config.allowCustom && config.items.length > 0 ? " · 支持自定义答案" : ""}${config.min === 0 ? " · 可跳过" : ""}`
    return <VStack alignment="leading" spacing={4}>
      <Text font="caption" foregroundStyle={accent}>{tags}</Text>
      <Text font={multi ? "headline" : "title2"} bold foregroundStyle={titleColor}>{config.question}</Text>
      {config.description ? <Text font={multi ? "caption" : "subheadline"} foregroundStyle={subColor}>{config.description}</Text> : null}
    </VStack>
  }

  function optionsView(config: Config, state: LiveState) {
    return <VStack spacing={10}>
      {config.items.map((item, itemIndex) => <Button key={`${item.id}-${itemIndex}`} buttonStyle="plain" disabled={locked}
        accessibilityLabel={item.description ? `${item.label}，${item.description}` : item.label} accessibilityValue={state.selected.includes(item.id) ? "已选中" : "未选中"}
        action={() => toggle(config, item.id)}>
        <HStack spacing={12} padding={14} background={{ style: state.selected.includes(item.id) ? active : multi ? soft : normal, shape: { type: "rect", cornerRadius: 16 } }}>
          {item.emoji ? <Text font="title2">{item.emoji}</Text> : null}
          <VStack alignment="leading" spacing={3}>
            <Text font="headline" foregroundStyle={titleColor}>{item.label}</Text>
            {item.description ? <Text font="caption" foregroundStyle={subColor}>{item.description}</Text> : null}
          </VStack>
          <Spacer />
          <Text foregroundStyle={accent}>{state.selected.includes(item.id) ? "✓" : config.single ? "○" : "□"}</Text>
        </HStack>
      </Button>)}
      {config.allowCustom ? <VStack alignment="leading" spacing={10} padding={14}
        background={{ style: state.customEnabled ? active : multi ? soft : normal, shape: { type: "rect", cornerRadius: 16 } }}>
        <Button buttonStyle="plain" disabled={locked} accessibilityLabel="其他 / 自定义答案" accessibilityValue={state.customEnabled ? "已选中" : "未选中"} action={() => toggleCustom(config)}>
          <HStack><Text font="headline" foregroundStyle={titleColor}>✍️ 其他 / 自定义答案</Text><Spacer /><Text foregroundStyle={accent}>{state.customEnabled ? "✓" : config.single ? "○" : "□"}</Text></HStack>
        </Button>
        {state.customEnabled ? <VStack alignment="leading" spacing={4}>
          <TextField title={config.customPlaceholder} value={state.text} onChanged={text => update(config, { text })} disabled={locked} />
          {config.min === 0 && !state.text.trim() ? <Text font="caption" foregroundStyle={subColor}>留空将跳过此题。</Text> : null}
        </VStack> : null}
      </VStack> : null}
    </VStack>
  }

  function errorView(entry: Evaluation) {
    const message = errors[entry.config.key] || entry.config.configError
    return message ? <Text font="caption" foregroundStyle="red">{message}</Text> : null
  }

  const submitText = typeof submitLabel === "string" && submitLabel.trim() ? submitLabel : quiet ? "静默提交" : "确认发送"
  if ((review && status === "idle") || status === "sent" || status === "pending" || status === "sending") {
    const receiptStatus = status === "idle" ? (busy ? "提交中…" : "待确认") : status === "sent" ? "✓ 已提交" : status === "pending" ? "已排队" : "发送中…"
    return <VStack alignment="leading" spacing={12} padding={16}
      background={{ style: { light: "#F5F7F4", dark: "#18211C" }, shape: { type: "rect", cornerRadius: 22 } }}>
      <HStack>
        <Text font="title2" bold foregroundStyle={titleColor}>我的答案</Text>
        <Spacer />
        <Text font="caption" foregroundStyle={accent}>{multi ? `${receiptStatus} · 已答 ${answered}/${configs.length} 题` : receiptStatus}</Text>
      </HStack>
      {multi && question ? <Text font="subheadline" foregroundStyle={subColor}>{question}</Text> : null}
      {status === "idle" ? <Text font="caption" foregroundStyle={subColor}>{quiet ? "仅供本轮助手读取，不新增聊天消息。" : "确认后，所有回答会合并为一条新消息。"}</Text> : null}
      {status === "pending" ? <Text font="caption" foregroundStyle={subColor}>可在聊天队列中编辑或取消。</Text> : null}
      {evaluations.map(({ config, chosen, custom, count }, i) => <VStack key={config.key} alignment="leading" spacing={8} padding={14}
        background={{ style: normal, shape: { type: "rect", cornerRadius: 16 } }}>
        <HStack><Text font="subheadline" foregroundStyle={subColor}>{multi ? `${i + 1}. ${config.question}` : config.question}</Text><Spacer /></HStack>
        {chosen.map(id => {
          const item = config.items.find(o => o.id === id)!
          return <Text key={id} font="headline" foregroundStyle={accent} padding={8}
            background={{ style: active, shape: { type: "rect", cornerRadius: 10 } }}>{`${item.emoji || "✓"} ${optionName(config, item)}`}</Text>
        })}
        {custom ? <Text font="body" foregroundStyle={titleColor}>{`✎ ${custom}`}</Text> : null}
        {!count ? <Text font="caption" foregroundStyle={subColor}>已跳过</Text> : null}
      </VStack>)}
      {status === "idle" ? <HStack spacing={14}>
        <Button disabled={busy} action={() => setReview(false)}><Text foregroundStyle={accent}>返回修改</Text></Button>
        <Button disabled={busy} buttonStyle="plain" action={submit}>
          <HStack padding={12} background={{ style: "#38704F", shape: { type: "rect", cornerRadius: 14 } }}>
            <Spacer /><Text font="headline" foregroundStyle="white">{busy ? "提交中…" : submitText}</Text><Spacer />
          </HStack>
        </Button>
      </HStack> : null}
    </VStack>
  }

  const statusText = {
    idle: invalid ? invalid.error : multi
      ? `已完成 ${answered}/${configs.length} 题，下一步预览，不会发送。`
      : `已选择 ${totalCount} 项，下一步预览，不会发送。`,
    failed: "发送中断，请在对话中重试，不要重复提交。",
    unavailable: "预览模式 · 在主聊天的卡片中才能提交。",
  }[status]

  const headerTags = multi
    ? `共 ${configs.length} 个问题${configs.some(c => c.allowCustom) ? " · 支持自定义答案" : ""}${configs.some(c => c.min === 0) ? " · 部分题目可跳过" : ""}`
    : `${configs[0].single ? "单选" : "多选"}${configs[0].allowCustom ? " · 支持自定义答案" : ""}${configs[0].min === 0 ? " · 可跳过" : ""}`
  const cardTitle = multi ? (typeof question === "string" ? question : "") : configs[0].question
  const cardDescription = multi ? (typeof description === "string" ? description : "") : configs[0].description
  const blocked = status !== "idle" || !!invalid || busy

  return <VStack alignment="leading" spacing={16} padding={20}
    background={{ style: { light: "#F5F7F4", dark: "#18211C" }, shape: { type: "rect", cornerRadius: 24 } }}>
    <VStack alignment="leading" spacing={6}>
      <Text font="caption" foregroundStyle={accent}>{headerTags}</Text>
      {cardTitle ? <Text font="title2" bold foregroundStyle={titleColor}>{cardTitle}</Text> : null}
      {cardDescription ? <Text font="subheadline" foregroundStyle={subColor}>{cardDescription}</Text> : null}
    </VStack>
    {multi
      ? <VStack spacing={12}>
        {evaluations.map((entry, index) => <VStack key={`${entry.config.id}-${index}`} alignment="leading" spacing={12} padding={16}
          background={{ style: normal, shape: { type: "rect", cornerRadius: 20 } }}>
          {questionHeader(entry.config, index)}
          {optionsView(entry.config, entry.live)}
          {errorView(entry)}
        </VStack>)}
      </VStack>
      : <VStack alignment="leading" spacing={10}>
        {optionsView(configs[0], liveOf(configs[0]))}
        {errorView(evaluations[0])}
      </VStack>}
    <Button buttonStyle="plain" disabled={blocked} action={() => { setError(""); setReview(true) }}>
      <HStack padding={16} background={{ style: blocked ? { light: "#6F7D73", dark: "#455B4C" } : "#38704F", shape: { type: "rect", cornerRadius: 16 } }}>
        <Spacer /><Text font="headline" foregroundStyle="white">查看我的答案</Text><Spacer />
      </HStack>
    </Button>
    <Text font="caption" foregroundStyle={subColor}>{statusText}</Text>
    {error || (!quiet && responseState.error) ? <Text font="caption" foregroundStyle="red">{error || responseState.error?.message || "发送失败"}</Text> : null}
  </VStack>
}
