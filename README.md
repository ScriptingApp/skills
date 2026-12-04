# Scripting App Skills

A collection of skills for the **Scripting app** AI agent, covering visual customization, rich chat output, web and media tools, messaging, travel lookups, and developer workflows.

## Available Skills

Click **Import** to open the skill directly in Scripting.

| Skill | Description | Install |
|---|---|---|
| [12306-ticket](./12306-ticket) | Query China Railway (12306) seat availability and station codes with zero dependencies: train numbers, departure/arrival times, durations, and remaining tickets per seat class. Query only — no login, no fares. | [Import](https://scripting.fun/import_skills?urls=%5B%22https%3A%2F%2Fgithub.com%2FScriptingApp%2Fskills%2Ftree%2Fmain%2F12306-ticket%22%5D) |
| [agent-scheduled-tasks](./agent-scheduled-tasks) | Schedule a message into an existing Agent chat session: a local notification carries the session id (subtitle) and task text (body), and a one-time Shortcuts automation sends it with no tap; includes listing, cancellation and cleanup of pending or delivered notifications. | [Import](https://scripting.fun/import_skills?urls=%5B%22https%3A%2F%2Fgithub.com%2FScriptingApp%2Fskills%2Ftree%2Fmain%2Fagent-scheduled-tasks%22%5D) |
| [ask-user](./ask-user) | Ask questions, request clarification or confirmation, and let users choose answers through native inline cards with single-choice, multiple-choice, and optional custom text input. Answers return to the same chat. | [Import](https://scripting.fun/import_skills?urls=%5B%22https%3A%2F%2Fgithub.com%2FScriptingApp%2Fskills%2Ftree%2Fmain%2Fask-user%22%5D) |
| [design-scripting-custom-gradient-background](./design-scripting-custom-gradient-background) | Add reusable custom gradient backgrounds to Scripting pages, with light and dark color schemes, configurable directions, persistence, and readability checks. | [Import](https://scripting.fun/import_skills?urls=%5B%22https%3A%2F%2Fgithub.com%2FScriptingApp%2Fskills%2Ftree%2Fmain%2Fdesign-scripting-custom-gradient-background%22%5D) |
| [google-workspace](./google-workspace) | Call Gmail, Google Calendar, and Google Tasks REST APIs from Scripting Runtime with shared Keychain OAuth. | [Import](https://scripting.fun/import_skills?urls=%5B%22https%3A%2F%2Fgithub.com%2FScriptingApp%2Fskills%2Ftree%2Fmain%2Fgoogle-workspace%22%5D) |
| [grounding-with-exa-search](./grounding-with-exa-search) | Ground answers with up-to-date web information via Exa Search, with multilingual and verifiable source URLs. | [Import](https://scripting.fun/import_skills?urls=%5B%22https%3A%2F%2Fgithub.com%2FScriptingApp%2Fskills%2Ftree%2Fmain%2Fgrounding-with-exa-search%22%5D) |
| [isomorphic-git](./isomorphic-git) | Run Git version control entirely on iOS: init, commit, branch, diff, stash, push, pull, clone, tag, and more. | [Import](https://scripting.fun/import_skills?urls=%5B%22https%3A%2F%2Fgithub.com%2FScriptingApp%2Fskills%2Ftree%2Fmain%2Fisomorphic-git%22%5D) |
| [media-download](./media-download) | Download authorized public audio or video, verify the result, and return a finalized local media file with inline playback. | [Import](https://scripting.fun/import_skills?urls=%5B%22https%3A%2F%2Fgithub.com%2FScriptingApp%2Fskills%2Ftree%2Fmain%2Fmedia-download%22%5D) |
| [phone-use](./phone-use) | See and operate the real iPhone screen: read the accessibility tree of any app, tap/type/paste/scroll/drag, list installed apps, read long lists, and batch calls through a local HTTP service. Requires the Loopback script for the developer tunnel. | [Import](https://scripting.fun/import_skills?urls=%5B%22https%3A%2F%2Fgithub.com%2FScriptingApp%2Fskills%2Ftree%2Fmain%2Fphone-use%22%5D) |
| [rich-charts](./rich-charts) | Render interactive SwiftUI Charts from structured data, including bar, line, pie, donut, area, and scatter charts. | [Import](https://scripting.fun/import_skills?urls=%5B%22https%3A%2F%2Fgithub.com%2FScriptingApp%2Fskills%2Ftree%2Fmain%2Frich-charts%22%5D) |
| [rich-maps](./rich-maps) | Render interactive MapKit UIs for markers, navigation, traffic, nearby places, itineraries, route comparison, exploration, and trip planning. | [Import](https://scripting.fun/import_skills?urls=%5B%22https%3A%2F%2Fgithub.com%2FScriptingApp%2Fskills%2Ftree%2Fmain%2Frich-maps%22%5D) |
| [ssh-manager](./ssh-manager) | Manage SSH servers, execute remote commands, and transfer files using password or key authentication. | [Import](https://scripting.fun/import_skills?urls=%5B%22https%3A%2F%2Fgithub.com%2FScriptingApp%2Fskills%2Ftree%2Fmain%2Fssh-manager%22%5D) |
| [tg-hub](./tg-hub) | Read and sync Telegram group and channel messages over MTProto with a local-first SQLite store, then search, filter, rank speakers and compute timeline stats offline. Signs in through an inline phone-number card. | [Import](https://scripting.fun/import_skills?urls=%5B%22https%3A%2F%2Fgithub.com%2FScriptingApp%2Fskills%2Ftree%2Fmain%2Ftg-hub%22%5D) |
| [weather-card](./weather-card) | Render an Apple Weather-style forecast card in chat, and query current, hourly, and 10-day WeatherKit data as structured JSON when the forecast drives a decision. | [Import](https://scripting.fun/import_skills?urls=%5B%22https%3A%2F%2Fgithub.com%2FScriptingApp%2Fskills%2Ftree%2Fmain%2Fweather-card%22%5D) |
| [x-mcp](./x-mcp) | Manage an X (Twitter) account through X's official API: post, read timelines and mentions, search, bookmarks, follows, likes, lists, Spaces, trends, Chat. One-time OAuth 2.0 authorization, then a dependency-free `node x.js` CLI. | [Import](https://scripting.fun/import_skills?urls=%5B%22https%3A%2F%2Fgithub.com%2FScriptingApp%2Fskills%2Ftree%2Fmain%2Fx-mcp%22%5D) |

## For Skill Developers

A skill is defined by its `SKILL.md`. Depending on its purpose, it may also include executable scripts, UI renderers, metadata, schemas, or vendored dependencies.

```text
skill-name/
├── SKILL.md
├── skill.json
├── schema.json
├── scripts/
└── vendor/
```

## License

MIT
