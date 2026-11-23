---
name: 12306-ticket
description: 查 12306 火车票余票与车站电报码。零依赖（只用 fetch），走 12306 公开接口，返回车次、时刻、历时和各席别余票；不查价格、不登录。
runtime: node
entry: scripts/12306.ts
metadata:
  display_name: "12306 查票"
  intent_patterns: "查火车票, 12306, 火车余票, 高铁票, 车次查询, 车站电报码, 北京到上海的高铁"
  required_tools: "run_shell_command"
---

# 12306 查票

用 12306 的公开接口查余票和车站码，**零第三方依赖**（不需要 MCP server、不装 npm 包、不占 UI 线程）。

## 调用方式

```bash
scripting-ts run <skill_dir>/scripts/12306.ts --queryparameters '<json>' --timeout 120
```

`<json>` 是一个对象，`command` 必填：

| command | 其余参数 | 作用 |
|---|---|---|
| `tickets` | `date`(yyyy-MM-dd，缺省今天)、`from`、`to` | 查余票 |
| `stations` | `keyword`（站名/城市/拼音） | 查 station_code（电报码） |
| `date` | — | 返回上海时区的今天 |

`from` / `to` 既可以写中文站名（`北京`、`上海虹桥`），也可以直接写电报码（`BJP`、`AOH`）。城市名会匹配到该城市的第一个站，要精确请写全站名。

## 示例

```json
{"command":"tickets","date":"2026-11-24","from":"北京","to":"上海"}
```

输出是给人看的文本，第一行是范围与趟数，之后每行一趟：

```text
2026-11-24 北京 → 上海，共 53 趟（余票数字为剩余张数）
G1 北京南 06:30 → 上海虹桥 11:24 (04:54) 商务座14 一等座有 无座有
```

## 说明与限制

- 车站表每次调用现取（`kyfw.12306.cn/otn/resources/js/framework/station_name.js`，约 170 KB，≈0.5–2 s），不落盘。
- 余票值可能是数字、`有`、`无`；只列出有票或有余量的席别。
- **不返回票价**（需要额外逐车次请求，会显著变慢）。需要价格时用官方 App。
- 查询 URL 路径从 `otn/leftTicket/init` 页面里读（`CLeftTicketUrl`），12306 换路径时不会失效。
- 高频调用可能被 12306 限流；一次会话里别连着刷几十次。
- 仅查询，不涉及登录、下单、占座。

## 出错时

脚本以 `{ok:false,error}` 形式返回，常见原因：站名没匹配上（先用 `stations` 查）、日期格式不对、被限流或网络不通。
