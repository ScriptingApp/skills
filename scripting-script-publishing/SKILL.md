---
name: scripting-script-publishing
description: Publish a Scripting script to GitHub and make it discoverable. Covers both the official ScriptingApp/scripts repository (script.json, distribution.json stable slug, README Import link, release .scripting package) and author-owned single- or multi-script repositories found through the scripting-script GitHub topic (trust unverified, scanned every 30 minutes), plus the unified registry index, GitHub operations for an on-device Agent, verification, and pre-publish checks. Use when the user asks to publish or share a Scripting script, create a script repository, register scripts for discovery, or make a GitHub repo discoverable.
metadata:
  display_name: "Publish Scripting Scripts"
  intent_patterns: "publish script, share script, script GitHub repo, make script discoverable, scripting-script topic, ScriptingApp/scripts, distribution.json, script registry, verify registry entry"
  required_tools: "run_shell_command"
---

# Publish and Share Scripting Scripts

## When to use

Use this skill when the user asks to:

- publish or share a Scripting script (project) on GitHub;
- create a repository for one or more scripts;
- register scripts so they appear in automatic discovery;
- make an existing GitHub repository discoverable;
- verify whether a script or repository appears in the unified registry.

## Choose the publication path

| Path | Use for | Discovery | Trust |
|---|---|---|---|
| **A. Official `ScriptingApp/scripts`** | scripts contributed to the official collection; PR required | released on push to `main` | `official` |
| **B. Author-owned repo** (single or multi-script) | scripts kept in the user's own repository; no PR | GitHub topic scan every 30 min (`7,37 * * * *`) | `unverified` |

Ask the user which path they want when it is not already clear; never push, open a PR, or change repo visibility/topics without confirmation.

---

## Path A — Official `ScriptingApp/scripts`

Repository: `https://github.com/ScriptingApp/scripts` (default branch `main`).

### 1. Add the script directory

Each script is one self-contained directory `Script Name/`:

```text
Focus Timer/
├── script.json        # required metadata
├── index.tsx          # entry file (default name; keep script.json "entry" in sync)
├── README.md          # optional
└── <capability files> # optional, e.g. widget.tsx, intent.tsx, notification.tsx
```

`Focus Timer/script.json` example:

```json
{
  "name": "Focus Timer",
  "localizedNames": { "en": "Focus Timer" },
  "description": "A simple focus timer with configurable sessions.",
  "localizedDescriptions": {
    "en": "A simple focus timer with configurable sessions."
  },
  "entry": "index.tsx",
  "version": "1.0.0",
  "icon": "timer",
  "color": "systemOrange",
  "permissions": [],
  "remoteResource": {
    "url": "https://github.com/ScriptingApp/scripts/tree/main/Focus%20Timer",
    "autoUpdateInterval": 86400
  }
}
```

Notes:

- `name`, `icon`, `color`, and an existing entry file are required by the registry builder.
- `version` must be SemVer (`1.2.3`); missing/invalid values fall back to `0.0.0`.
- `localizedDescriptions.en` (or `description`) supplies the registry summary (max 300 chars).
- `permissions` lists Scripting permissions the script uses.
- `remoteResource` is optional: set `url`, `autoUpdateInterval` (seconds) and `hash` when the installed script should poll the GitHub directory for updates; set it to `null` when not needed.
- Then run from the `ScriptingApp/scripts` root (or via the workflow):

```bash
scripting-ts project "Focus Timer" --check
scripting-ts project "Focus Timer"
```

`--check` validates transpile/build readiness without executing; run the script normally to exercise its UI.

### 2. Register the stable slug in `distribution.json`

Edit the root `distribution.json`:

```json
{
  "focus-timer": "Focus Timer"
}
```

Rules:

- Format is `"stable-slug": "Directory Name"`; slug regex `^[a-z0-9]+(?:-[a-z0-9]+)*$`, length 2–48.
- **Never rename or reuse a published slug.** It becomes the release filename (`<slug>.scripting`) and the stable download URL. To change a directory name, change only the value; to retire a script, remove the directory and its mapping (this breaks its `latest` link).
- The workflow requires a one-to-one mapping between `distribution.json` and directories containing `script.json`.

### 3. Add the README Import link

Add a row to the root `README.md` table (keep it near alphabetical order):

```markdown
| [Focus Timer](./Focus%20Timer) | A simple focus timer with configurable sessions. | [Import](https://scripting.fun/import_scripts?urls=%5B%22https%3A%2F%2Fgithub.com%2FScriptingApp%2Fscripts%2Freleases%2Flatest%2Fdownload%2Ffocus-timer.scripting%22%5D) |
```

- Keep the `releases/latest/download/<slug>.scripting` URL and its exact percent-encoding (`%5B%22` … `%22%5D`); the workflow publishes `.scripting` packages on every push to `main`.

### 4. Release and stable URL

- Pushes to `main` trigger `.github/workflows/release.yml`, which packages every registered script directory (without rewriting files), verifies uploads, checks stable downloads, and retains the three most recent automated releases.
- Stable package URL: `https://github.com/ScriptingApp/scripts/releases/latest/download/<slug>.scripting`
- Do not force-push `main`; open a PR from a feature branch instead.

### 5. PR description

Include the script name/slug, what it does, and a checklist:

```markdown
## Add focus-timer (Focus Timer)

- [ ] `Focus Timer/` contains `script.json` and entry file
- [ ] `distribution.json` maps a new `"focus-timer"` slug (not renamed/reused)
- [ ] `README.md` Import link added
- [ ] Tested locally: `scripting-ts project "Focus Timer" --check` and a normal run
- [ ] No secrets, tokens, or personal credentials in files
```

---

## Path B — Author-owned repository (no PR)

Any public GitHub repository tagged with the topic **`scripting-script`** is scanned by a scheduled workflow in `ScriptingApp/scripts` (cron `7,37 * * * *`, every 30 minutes off the top of the hour, plus manual `workflow_dispatch`). No pull request is needed.

Repository requirements:

- **Public**, **not a fork**, **not archived**.
- Topic must be exactly `scripting-script` (other topics may coexist).
- Choose **one** layout:

**Single script** — root `script.json` at the repository root plus the entry file (default `index.tsx`). The slug is derived from the repository name, so name the repo `focus-timer` to get slug `focus-timer`:

```text
focus-timer/
├── script.json    # name, icon, color required; entry defaults to index.tsx
├── index.tsx
└── README.md
```

```json
{
  "name": "Focus Timer",
  "description": "A simple focus timer with configurable sessions.",
  "localizedDescriptions": { "en": "A simple focus timer with configurable sessions." },
  "version": "1.0.0",
  "icon": "timer",
  "color": "systemOrange",
  "author": { "name": "Jane Doe", "github": "janedoe" },
  "permissions": []
}
```

**Multiple scripts** — add a root `scripting-repo.json` and one directory per script:

```text
my-scripts/
├── scripting-repo.json
└── scripts/
    ├── focus-timer/
    │   ├── script.json
    │   └── index.tsx
    └── notes/
        ├── script.json
        └── index.tsx
```

```json
{
  "schemaVersion": 1,
  "scripts": [
    { "slug": "focus-timer", "path": "scripts/focus-timer", "tags": ["productivity", "timer"] },
    { "slug": "notes", "path": "scripts/notes", "tags": ["notes"] }
  ]
}
```

- `schemaVersion` must be `1`; `scripts` is a non-empty array.
- Each `path` directory holds its own `script.json`, entry file, and optional capability files.
- `tags` is optional: max 8, each `^[a-z0-9-]{1,24}$`.
- When `scripting-repo.json` exists, it takes precedence over a root `script.json` for that repository.

What discovery records:

- Entries are validated, hashed (deterministic tree hash), and published as **`trust: "unverified"`**; they are never verified or merged into official entries. In user-facing wording, describe them as **third-party** scripts (the internal trust value stays `unverified`).
- `author` defaults to the repo owner; `license` comes from `LICENSE` or the repo license; `version` defaults to `0.0.0` if invalid.
- The scanner runs on the `7,37 * * * *` schedule (at most every 30 minutes); pushing new commits (bump `version` when behavior changes) updates the entry on the next scan.

---

## Unified registry index

Single public index (branch `registry`):

```text
https://raw.githubusercontent.com/ScriptingApp/scripts/registry/registry.json
```

Top-level document: `schemaVersion`, `version`, `generatedAt`, `scripts[]`. Each entry carries:

- identity: `slug`, `name`, `localizedNames`, `summary`, `icon`, `author`, `contributors`
- source: `version`, `path`, plus `repo` + `ref` + `sourceUrl` (external) or `package` `{url, sha256, size}` (official)
- integrity and metadata: `sha256` (tree hash), `capabilities`, `permissions`, `tags`, `license`, `addedAt`, `updatedAt`
- trust: `trust` is one of:
  - `official` — curated in `ScriptingApp/scripts`; includes the `.scripting` package URL.
  - `community` — reviewed/curated entries that are not part of the official release pipeline.
  - `unverified` — automatically discovered from GitHub topics; describe these to users as **third-party** scripts, and examine the source before installing.
- **Official slug precedence**: entries are deduplicated by slug, and official entries win. An external entry whose slug collides with an official (or earlier) slug is dropped — pick a distinct slug.

Verify after publishing:

```bash
# Unified index: find the entry by slug (use python or jq if available)
curl -fsSL https://raw.githubusercontent.com/ScriptingApp/scripts/registry/registry.json

# Search repositories carrying the topic
curl -fsSL -H "Accept: application/vnd.github+json" \
  "https://api.github.com/search/repositories?q=topic:scripting-script"

# Confirm files via API (returns base64 content and the blob sha) and raw URL
curl -fsSL -H "Accept: application/vnd.github+json" \
  "https://api.github.com/repos/<owner>/<repo>/contents/script.json"
curl -fsSL "https://raw.githubusercontent.com/<owner>/<repo>/<branch>/script.json"
```

Allow up to 30 minutes (the next `7,37 * * * *` tick) after adding the topic or pushing commits. For official scripts, wait for the release workflow run on `main` before checking the `.scripting` URL.

---

## GitHub operations for an on-device Agent

Prefer the installed `isomorphic-git` skill (`<skills_dir>/isomorphic-git/scripts/git.ts`) for local clone/branch/add/commit/push, and GitHub REST API or GitHub MCP for topics, PRs, and workflow dispatch. Never print a personal access token; credentials live in the Keychain (isomorphic-git prompts/reads them itself) or in tool secrets.

### Clone, branch, commit, push (isomorphic-git skill)

```bash
# Clone (public repo needs no auth; push uses the stored token)
scripting-ts run <skills_dir>/isomorphic-git/scripts/git.ts --queryparameters '{"command":"clone","dir":"<workspace>/<repo>","name":"<repo-name>","url":"https://github.com/<owner>/<repo>.git","ref":"main","depth":1,"singleBranch":true,"timeoutMs":180000}'

# Create and check out a feature branch
scripting-ts run <skills_dir>/isomorphic-git/scripts/git.ts --queryparameters '{"command":"branch","dir":"<workspace>/<repo>","name":"feat/publish-focus-timer"}'

# Stage all changes, commit, push
scripting-ts run <skills_dir>/isomorphic-git/scripts/git.ts --queryparameters '{"command":"add","dir":"<workspace>/<repo>","filepath":"."}'
scripting-ts run <skills_dir>/isomorphic-git/scripts/git.ts --queryparameters '{"command":"commit","dir":"<workspace>/<repo>","message":"Add focus-timer script","author":{"name":"<Name>","email":"<email>"}}'
scripting-ts run <skills_dir>/isomorphic-git/scripts/git.ts --queryparameters '{"command":"push","dir":"<workspace>/<repo>","remote":"origin","ref":"feat/publish-focus-timer"}'
```

- The clone stores `.git` in the App Group, not in the working directory; that is expected.
- If native `git` is available in the user's environment, equivalent commands are fine.
- Never pass `force` / force-push `main`.

### Add or update the discovery topic

`PUT /repos/{owner}/{repo}/topics` **replaces** the whole topic list, so read existing topics first with `GET /repos/{owner}/{repo}/topics` and send the merged list (`"names": ["existing-topic", "scripting-script"]`).

```http
PUT https://api.github.com/repos/<owner>/<repo>/topics
Accept: application/vnd.github+json
Authorization: Bearer <token>
X-GitHub-Api-Version: 2022-11-28

{"names":["scripting-script"]}
```

The repo must be public; also confirm the topic is exactly `scripting-script` (lowercase, single hyphen).

### Update a file through the API (alternative to clone/push)

```http
GET https://api.github.com/repos/ScriptingApp/scripts/contents/distribution.json?ref=main
```

Decode the returned base64 `content`, add the new `"slug": "Directory Name"` mapping, then:

```http
PUT https://api.github.com/repos/ScriptingApp/scripts/contents/distribution.json
Accept: application/vnd.github+json
Authorization: Bearer <token>

{
  "message": "Add focus-timer to distribution",
  "content": "<base64 of updated JSON>",
  "sha": "<blob sha from GET>",
  "branch": "feat/scripting-script-publishing"
}
```

Use the returned `content.sha` on every subsequent update — the `sha` is the file's last blob hash. Creating a branch via API uses `POST /repos/{owner}/{repo}/git/refs` with `{"ref":"refs/heads/<branch>","sha":"<main sha>"}`.

### Open the PR (official path only)

```http
POST https://api.github.com/repos/ScriptingApp/scripts/pulls
Accept: application/vnd.github+json
Authorization: Bearer <token>

{
  "title": "Add focus-timer script",
  "head": "feat/publish-focus-timer",
  "base": "main",
  "body": "## Add focus-timer (Focus Timer)\n\n- [x] script.json + index.tsx\n- [x] distribution.json stable slug\n- [x] README Import link\n- [x] Tested locally"
}
```

GitHub MCP equivalents (`create_branch`, `create_or_update_file`, `create_pull_request`) are fine when configured.

### Trigger discovery immediately (optional)

```http
POST https://api.github.com/repos/ScriptingApp/scripts/actions/workflows/discover.yml/dispatches
Accept: application/vnd.github+json
Authorization: Bearer <token>

{"ref":"main"}
```

Requires a token with Actions write access on `ScriptingApp/scripts`; otherwise wait for the next `7,37 * * * *` cron run.

---

## Validation and checklist before publishing

For any path:

- [ ] `script.json` has `name`, `icon`, `color`, valid SemVer `version`, and a `description`/`localizedDescriptions.en` summary; entry file exists (`entry` defaults to `index.tsx`).
- [ ] Slug matches `^[a-z0-9]+(?:-[a-z0-9]+)*$`, is 2–48 chars, and is not an existing official or previously used slug.
- [ ] Capability files (e.g. `widget.tsx`, `intent.tsx`, `keyboard.tsx`) that the script expects are present next to the entry; `permissions` lists what it uses.
- [ ] Script was tested locally (`scripting-ts project "<Script Name>" --check` and a real run; UI verified).
- [ ] No secrets, tokens, API keys, or personal credentials in `script.json`, `README.md`, or any committed file.
- [ ] No symlinks inside the script directory; keep the script under the 20 MiB limit; avoid Git LFS pointers.
- [ ] Licenses preserved: do not strip third-party notices; the official repository is GPL-3.0-only unless otherwise noted.

For Path A (official):

- [ ] `distribution.json` maps `"stable-slug": "Directory Name"` and is valid JSON; **never rename or reuse** a published stable ID.
- [ ] README table row added with the encoded `import_scripts` link.
- [ ] PR opened against `main` from a feature branch with the checklist above.

For Path B (author-owned):

- [ ] Repository is public, not a fork, not archived.
- [ ] Single script: root `script.json` + entry. Multi-script: root `scripting-repo.json` with `schemaVersion: 1`, non-empty `scripts[]`, each `path` containing `script.json` + entry.
- [ ] Topic set to exactly `scripting-script` (existing topics preserved).
- [ ] No PR is needed; expect `trust: "unverified"` in the unified registry within 30 minutes (or dispatch `discover.yml`).

---

## Safety

- Confirm with the user before pushing, opening a PR, making a repository public, or posting public topics.
- Never print or commit tokens or secrets; never echo Authorization headers or Keychain values.
- Do not force-push `main` or rewrite published history; use feature branches and PRs.
- Do not rename or delete published official slugs, and preserve existing licenses and copyright notices.
