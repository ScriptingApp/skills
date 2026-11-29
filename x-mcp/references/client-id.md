# Getting an X OAuth 2.0 Client ID (one-time)

X has no dynamic client registration, so every client — including this skill — needs a Client ID from an app you create yourself. It takes about five minutes and costs nothing. Flow verified 2026-11.

## 1. Open a developer account

Go to `https://developer.x.com/en/portal/dashboard`. If you are not signed in you land on X's login page first. A new account is then sent to `console.x.com/onboarding`, which asks for three things:

- **Account Name** — anything; it shows up as "Hello, XXX".
- **Use cases** — describe the purpose in English, for example:
  `Personal single-user automation of my own X account through an AI agent: reading my timeline, mentions and bookmarks, and creating posts or replies on my behalf when I ask. No bulk scraping, no data redistribution, no multi-user service.`
- Tick **Developer Agreement & Policy** (the marketing-emails box is optional).

Submit. You land on `console.x.com/accounts/<account-id>`, and an app for your account usually already exists (named `<account-id><AccountName>`).

## 2. Create an app (or reuse the generated one)

`Apps` → the existing app, or `Create app`. The name does not matter.

## 3. Open User authentication settings

App page → the `OAuth 2.0 keys` block → **User authentication settings** → `Set up`. Fill in:

| Field | Value |
|---|---|
| App permissions | **Read and write** (pick Read if you only need reads; switching to write later requires re-authorization) |
| Type of App | **Native app** (public client, PKCE, no secret). Web app / automated app also works and adds a Client Secret |
| Callback URI / redirect URL | **`http://127.0.0.1:8080/callback`** — exact match required (scheme, port, path) |
| Website URL | Any valid URL, e.g. `https://example.com` |
| Organization name / URL, ToS, Privacy | Leave blank |

Click `Save changes`.

> Only OAuth 2.0 is configured here. The "App permissions … These permissions enable OAuth 1.0a Authentication" note at the top of the page refers to OAuth 1.0a, but both versions share the same permission choice.

## 4. Copy the Client ID

Back on the app page, under `OAuth 2.0 keys`:

- **Client ID** — a long string (e.g. `AbCdEf1234...XyZ9`). This is what the skill needs. It is not a secret and is safe to paste into a chat.
- **Client Secret** — only used by confidential clients; keep it private.

## 5. Hand the Client ID to the skill

```bash
node "<skill_dir>/x.js" login --client-id "<CLIENT_ID>"
```

It prints an authorize URL. Open it in Safari; after approval the redirect lands on `127.0.0.1:8080` and the skill stores the tokens. If the app was suspended and the callback was missed, the browser stops at `http://127.0.0.1:8080/callback?state=...&code=...` — pass that whole URL to:

```bash
node "<skill_dir>/x.js" login --complete "<full URL or code>"
```

## 6. Quota and billing (read this)

- New accounts are **Pay Per Use** with a $0 balance. Real API calls fail while the balance is zero (`tools/list` style metadata calls are free, but `create_posts`, `search_posts_all` and friends are not).
- Buy credits at `console.x.com/accounts/<id>/billing/credits`; check the balance with `node "<skill_dir>/x.js" call get_usage_credits '{}'`.
- Reads and writes are billed per request, writes and searches cost more, and writes are rate-limited harder. Back off on 429.

## 7. One live grant per App and user

X keeps a single live OAuth grant per `(App, user)`. Logging in from a second client with the same Client ID revokes the first one, and the first will fail its next refresh with `invalid_grant`. If you need several clients, create one App per client.
