/**
 * 12306 查票 / 查车站 —— 零依赖实现。
 * 只用 fetch + 12306 公开接口；没有 SDK、axios、zod、date-fns。
 */
import { Script } from 'scripting'

const API_BASE = 'https://kyfw.12306.cn'
const STATION_JS = 'https://kyfw.12306.cn/otn/resources/js/framework/station_name.js'
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/124.0 Safari/537.36'

type Station = { code: string; name: string; pinyin: string; short: string; city: string }
type Request = { command: string; date?: string; from?: string; to?: string; keyword?: string }

async function getText(url: string, headers: Record<string, string> = {}) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'zh-CN,zh;q=0.9', ...headers },
    redirect: 'follow',
  })
  return { res, text: await res.text() }
}

function parseStations(raw: string): Station[] {
  const body = raw.replace(/^[^']*'/, '').replace(/';?\s*$/, '')
  const cells = body.split('|')
  const out: Station[] = []
  for (let i = 0; i + 9 < cells.length; i += 10) {
    const g = cells.slice(i, i + 10)
    if (!g[2] || !g[1]) continue
    out.push({ name: g[1], code: g[2], pinyin: g[3], short: g[4], city: g[7] })
  }
  return out
}

async function stations(): Promise<Station[]> {
  const { text } = await getText(STATION_JS)
  const list = parseStations(text)
  if (!list.length) throw new Error('车站表解析为空（12306 可能返回了错误页）')
  return list
}

function findStation(list: Station[], input: string | undefined): Station | null {
  const s = String(input ?? '').trim().replace(/站$/, '')
  if (!s) return null
  if (/^[A-Z]+$/.test(s)) {
    const hit = list.find(x => x.code === s)
    if (hit) return hit
  }
  const flat = (v: string) => v.replace(/\s/g, '')
  return (
    list.find(x => x.name === s) ??
    list.find(x => flat(x.name) === flat(s)) ??
    list.find(x => x.city === s) ??
    list.find(x => x.pinyin === s.toLowerCase()) ??
    null
  )
}

function cookiesFrom(res: Response) {
  const anyRes = res as any
  const raw: string[] =
    typeof anyRes.headers.getSetCookie === 'function'
      ? anyRes.headers.getSetCookie()
      : String(anyRes.headers.get('set-cookie') ?? '').split(/,(?=[^;]+=)/)
  return raw
    .map(c => String(c).split(';')[0].trim())
    .filter(c => c.includes('='))
    .join('; ')
}

const SEATS: [number, string][] = [
  [32, '商务座'],
  [31, '一等座'],
  [30, '二等座'],
  [21, '高级软卧'],
  [23, '软卧'],
  [28, '硬卧'],
  [24, '软座'],
  [29, '硬座'],
  [26, '无座'],
  [25, '特等座'],
  [33, '动卧'],
]

function today(): string {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10)
}

async function searchTickets(date: string, from: string, to: string) {
  const list = await stations()
  const a = findStation(list, from)
  const b = findStation(list, to)
  if (!a) return `未找到出发站：${from}（可先用 command=stations 查）`
  if (!b) return `未找到到达站：${to}（可先用 command=stations 查）`

  const init = await getText(`${API_BASE}/otn/leftTicket/init`)
  const cookie = cookiesFrom(init.res)
  const path = init.text.match(/var\s+CLeftTicketUrl\s*=\s*'(.+?)'/)?.[1] ?? 'leftTicket/queryZ'

  const qs = new URLSearchParams({
    'leftTicketDTO.train_date': date,
    'leftTicketDTO.from_station': a.code,
    'leftTicketDTO.to_station': b.code,
    purpose_codes: 'ADULT',
  })
  const { text } = await getText(`${API_BASE}/otn/${path}?${qs}`, cookie ? { Cookie: cookie } : {})

  let data: any
  try {
    data = JSON.parse(text)
  } catch {
    return `查询失败：12306 返回非 JSON（${text.slice(0, 120)}）`
  }
  const rows: string[] = data?.data?.result ?? []
  if (!rows.length) return `没有查到 ${date} ${a.name} → ${b.name} 的车次。`

  const names: Record<string, string> = data.data.map ?? {}
  const lines = [`${date} ${a.name} → ${b.name}，共 ${rows.length} 趟（余票数字为剩余张数）`]
  for (const line of rows) {
    const f = line.split('|')
    const seats = SEATS.map(([i, label]) => {
      const v = f[i]
      return v && v !== '无' && v !== '--' && v !== '*' ? `${label}${v}` : null
    })
      .filter(Boolean)
      .join(' ')
    lines.push(
      `${f[3]} ${names[f[6]] ?? a.name} ${f[8]} → ${names[f[7]] ?? b.name} ${f[9]} (${f[10]})` +
        (f[11] === 'Y' ? '' : ' [不可购]') +
        (seats ? ` ${seats}` : ' 无票'),
    )
  }
  return lines.join('\n')
}

async function main(req: Request) {
  const command = req.command ?? 'date'
  if (command === 'date') return today()
  if (command === 'stations') {
    const list = await stations()
    const k = String(req.keyword ?? '').trim()
    if (!k) return '需要 keyword（站名/城市/拼音）'
    const hit = list.filter(
      x => x.name.includes(k) || x.city.includes(k) || x.pinyin.startsWith(k.toLowerCase()),
    )
    if (!hit.length) return `没有匹配「${k}」的车站`
    return hit
      .slice(0, 40)
      .map(x => `${x.name}\t${x.code}\t${x.city}\t${x.pinyin}`)
      .join('\n')
  }
  if (command === 'tickets') {
    if (!req.from || !req.to) return '需要 from 和 to（站名或电报码）'
    const date = req.date || today()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'date 需要 yyyy-MM-dd'
    return searchTickets(date, req.from, req.to)
  }
  return `未知 command：${command}（可用 tickets / stations / date）`
}

const G: any = globalThis as any

const params: Request = (Script.queryParameters as unknown as Request) ?? { command: 'date' }

function finish(result: unknown) {
  Script.exit(result)
}

main(params)
  .then(result => finish(result))
  .catch(error => finish(`Error: ${error?.message ?? error}`))
