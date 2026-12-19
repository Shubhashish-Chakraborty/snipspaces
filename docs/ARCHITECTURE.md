# Architecture

SnipSpaces is a single-origin web app: the built SPA and a small backend-for-frontend (BFF) under `/api/*`, on
Cloudflare Workers or in one Node process (see "Deployment shape"). The BFF exists for three reasons only: the OAuth token exchange needs the client secret,
the access token must never reach browser JavaScript, and the strict CSP (`connect-src 'self'`) requires every
network call to be same-origin. **No gist data is stored on the server**: it passes through the proxy and is
cached only in the user's browser (IndexedDB).

## Components

```mermaid
flowchart LR
  subgraph Browser
    UI[React workspace<br/>explorer · tabs · Monaco · palette]
    Store[(IndexedDB / Dexie<br/>gists · files · drafts · revisions · meta)]
    Sync[Sync engine]
    Gov[Rate-limit governor<br/>serial REST queue P0/P1/P2]
    Raw[Raw queue<br/>concurrency 4]
    Search[Search worker]
    UI -- useLiveQuery --> Store
    UI -- commands --> Sync
    Sync --> Store
    Sync --> Gov
    Sync --> Raw
    Store --> Search
  end
  subgraph "apps/api (Hono)"
    Auth[/api/auth/*<br/>login · callback · session · logout · revoke/]
    Proxy[/api/github/*<br/>allowlisted proxy/]
    RawEp[/api/raw<br/>gist.githubusercontent.com only/]
    Static[SPA static files<br/>production only]
    Sec[security headers · CSRF · body limit · token-bucket limiter · request id · redacted logs]
    Upstream{{upstream fetch<br/>real GitHub or in-process mock}}
  end
  Gov -- same-origin fetch --> Proxy
  Raw -- same-origin fetch --> RawEp
  UI -- session --> Auth
  Auth --> Upstream
  Proxy --> Upstream
  RawEp --> Upstream
  Upstream --> GH[(api.github.com<br/>github.com/login/oauth<br/>gist.githubusercontent.com)]
```

### apps/api

| Module                           | Responsibility                                                                                                                                                                                     |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `env.ts`                         | zod-validated configuration. Fails fast with readable messages. Refuses `MOCK_GITHUB=true` in production.                                                                                          |
| `crypto/cookie-crypto.ts`        | AES-256-GCM sealing with Web Crypto. Keys derived from `SESSION_SECRET` with HKDF-SHA256, one key per purpose (session, oauth). Accepts `SESSION_SECRET_PREVIOUS` for rotation.                    |
| `auth/*`                         | OAuth web flow with PKCE (S256), token exchange, refresh (serialized per session by an in-memory lock), revoke, session endpoint.                                                                  |
| `github/allowlist.ts`            | Method + strict-regex route allowlist and query-parameter allowlist. Everything else is 404.                                                                                                       |
| `github/proxy.ts`                | Forwards allowlisted calls with the bearer token, fixed `Accept`/`X-GitHub-Api-Version`/`User-Agent`; passes conditional headers in and cache/rate-limit headers out; 15 s timeout.                |
| `github/raw.ts`                  | Fetches `gist.githubusercontent.com` content after strict URL validation (`packages/shared/raw-url`). No token, no REST quota.                                                                     |
| `security/*`                     | CSP and security headers, CSRF (header + Origin), token-bucket limiter (per IP and per session).                                                                                                   |
| `logger.ts`                      | pino with redaction of tokens, cookies, auth headers and bodies. Request ids on every line.                                                                                                        |
| `upstream.ts`                    | `UpstreamFetch = (req: Request) => Promise<Response>`. Real mode is global `fetch`; mock mode routes the request to the in-process fake GitHub (`mock/*`). Handlers never know which one they use. |
| `app.ts`                         | Builds the Hono app from config + dependencies. Web-standard only (portable to Workers).                                                                                                           |
| `server.ts`                      | Node adapter (development, Docker): env loading, static files, client IP, listen.                                                                                                                  |
| `worker.ts`, `worker-handler.ts` | Cloudflare Workers adapter: config from variables, client IP, page fallback. `worker-mock.ts` is for local tests only.                                                                             |

### apps/web

| Area                                                      | Responsibility                                                                                                          |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `lib/api/*`                                               | The only code that calls `fetch`. Adds CSRF header, maps responses to typed errors.                                     |
| `lib/sync/governor.ts`                                    | Serial REST queue with priorities, rate-limit snapshot, pauses and back-off, write spacing.                             |
| `lib/sync/raw-queue.ts`                                   | Raw content queue: concurrency 4, ≤ 20 starts/s, back-off on 429, urgent lane for opened files.                         |
| `lib/sync/github-client.ts`                               | Typed, zod-validated GitHub operations over the two queues.                                                             |
| `lib/sync/engine.ts`                                      | Revalidation, reconciliation, hydration, drafts and every write (move, duplicate included). Only writer of synced data. |
| `lib/sync/history.ts`                                     | Revision list (ETag) and revision contents (cached forever).                                                            |
| `lib/sync/secret-gate.ts`                                 | Secret check every content write passes (rules in `packages/shared/secrets`).                                           |
| `lib/search/*`                                            | Pure full-text scan and corpus builder, used by the search worker.                                                      |
| `lib/sync/instance.ts`                                    | The singletons (governor, raw queue, client, engine).                                                                   |
| `lib/db/schema.ts`                                        | Dexie schema: gists, files, drafts, revisions, pendingWrites, meta.                                                     |
| `stores/*`                                                | Zustand UI state: theme, settings, tabs (persisted to IndexedDB), dialogs, toasts, editor status.                       |
| `components/workbench/*`                                  | Activity bar, side bar, banners, status bar, workbench layout.                                                          |
| `features/explorer/*`                                     | Pure tree model (folders from descriptions) and the virtualized ARIA tree.                                              |
| `features/editor/*`                                       | Tab strip, file editor (drafts, autosave), lazy Monaco chunk (`monaco/*`).                                              |
| `features/actions.ts`                                     | User actions: engine calls wrapped with dialogs, toasts and tab updates.                                                |
| `features/search/*`                                       | Search panel, worker and worker client.                                                                                 |
| `features/palette/*`                                      | Command palette, Quick Open, language picker.                                                                           |
| `features/timeline`, `features/diff`, `features/conflict` | Revision list, diff tab, conflict view.                                                                                 |
| `features/markdown`                                       | The preview tab and the sanitized renderer (lazy).                                                                      |
| `lib/file-icons.ts`, `file-icons.plugin.ts`               | File type icons: the theme's table at build time, its SVGs as static files.                                             |

### packages/shared

zod schemas for GitHub payloads and our own API, the description-convention parser/serializer, raw-URL
validation and secret-scan rules. Pure TypeScript, no runtime dependencies besides zod, consumed as source
via package `exports` subpaths (no barrel file).

## Data flow rules

1. Components read from IndexedDB (`useLiveQuery`) and never call `fetch`.
2. The sync engine is the only writer of synced data; drafts are written by the editor through a small drafts API.
3. All REST calls go through one serial queue (the governor). Raw content fetches use a separate queue (they do not
   consume REST quota), concurrency 4.
4. The server holds no gist data. Its only state is in-memory: rate-limiter buckets, refresh locks, a small
   `GET /user` ETag cache keyed by login.

## Sequence: login

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant A as apps/api
  participant G as github.com
  B->>A: GET /api/auth/login
  A->>A: state = random 32B, verifier = random 32B, challenge = S256(verifier)
  A-->>B: 302 to github.com/login/oauth/authorize?client_id&redirect_uri&scope=gist&state&code_challenge&code_challenge_method=S256<br/>Set-Cookie snipspaces_oauth = seal({state, verifier}) (10 min, HttpOnly, SameSite=Lax)
  B->>G: authorize (user consents)
  G-->>B: 302 /api/auth/callback?code&state
  B->>A: GET /api/auth/callback?code&state (+ snipspaces_oauth cookie)
  A->>A: open cookie, constant-time compare state
  A->>G: POST /login/oauth/access_token (client_id, client_secret, code, redirect_uri, code_verifier) Accept: json
  G-->>A: { access_token, refresh_token?, expires_in? } or { error }
  A->>G: GET api.github.com/user (login)
  A-->>B: 302 / + Set-Cookie snipspaces_session = seal({accessToken, refreshToken?, expiresAt?, login}); clear snipspaces_oauth
  Note over A,B: Any failure redirects to /?auth_error=<code> (denied, state_mismatch, exchange_failed, network)
```

## Sequence: proxied request with transparent refresh

```mermaid
sequenceDiagram
  autonumber
  participant Q as Governor (browser)
  participant A as apps/api
  participant G as api.github.com
  Q->>A: GET /api/github/gists?per_page=100 (If-None-Match: etag)
  A->>A: allowlist(method, path, query) else 404
  A->>A: open session cookie else 401
  alt expiresAt within 5 min and refresh token present
    A->>A: acquire per-session lock
    A->>G: POST /login/oauth/access_token grant_type=refresh_token
    G-->>A: new tokens
    A->>A: release lock, Set-Cookie with new session
  end
  A->>G: GET /gists?per_page=100 Authorization: Bearer, fixed Accept + API version, If-None-Match
  G-->>A: 304 (free) or 200 + ETag, Link, x-ratelimit-*
  A-->>Q: same status, whitelisted headers, Cache-Control: no-store
  Q->>Q: update rate-limit snapshot from headers
```

## Sequence: sync (revalidation)

```mermaid
sequenceDiagram
  autonumber
  participant S as Sync engine
  participant D as IndexedDB
  participant Q as Governor
  S->>D: read meta.listEtags[1], lastFullSyncAt
  S->>Q: P2 GET /gists?per_page=100&page=1 If-None-Match
  alt 304 and last full reconcile < 6 h
    Q-->>S: 304 (zero cost) → done
  else 200 or reconcile due
    loop each page (from Link: page numbers only)
      Q-->>S: page n + ETag
      S->>D: upsert gists whose updated_at changed; store per-page ETag
    end
    opt full reconcile (manual refresh or every 6 h)
      S->>D: delete local gists whose ids were not seen (keep dirty drafts as local drafts)
    end
    S->>S: enqueue hydration via raw queue (text files ≤ 512 KB, newest first, skip known blob shas)
  end
```

## Sequence: save and conflict

```mermaid
sequenceDiagram
  autonumber
  participant E as Editor
  participant D as IndexedDB
  participant S as Sync engine
  participant Q as Governor
  E->>D: draft {content, baseUpdatedAt, baseContentKey} (debounced 300 ms)
  E->>S: save (Ctrl/Cmd+S)
  S->>S: secret check (stops here until the user agrees)
  S->>Q: P0 GET /gists/:id If-None-Match
  alt updated_at moved AND a drafted file's content moved too
    S-->>E: conflict tab: Theirs vs Mine (diff editor)
    E->>S: save with reviewedUpdatedAt (or Take Theirs: discard draft)
    Note over S: written only if GitHub is still at reviewedUpdatedAt
  else
    S->>Q: P0 PATCH /gists/:id (drafted files only), ≥1 s after previous write
    Q-->>S: 200 gist
    S->>D: update gist + files from PATCH response, delete drafts (no extra GET)
  end
```

## Mock GitHub

`MOCK_GITHUB=true` replaces the upstream with an in-process Hono app that emulates `api.github.com`,
`github.com/login/oauth/*` and `gist.githubusercontent.com` from deterministic generated fixtures
(~150 gists, public/secret mix, multi-file, a truncated file, folder-convention descriptions, history).
It implements ETags and 304s, rate-limit headers, Link pagination, PKCE verification, expiring tokens with
refresh, and a control endpoint to simulate primary/secondary rate limits. Its browser-facing authorize page is
served at `/api/mock-github/login/oauth/authorize` so the full login redirect flow runs locally. The server refuses
to start with the mock when `NODE_ENV=production`.

## Deployment shape

The live site is one Cloudflare Worker: Cloudflare's asset server delivers the built web app, and `worker.ts`
runs the same Hono app for `/api/*` and `/healthz` (D-060). Many short-lived copies run, so anything kept in
memory (rate-limit buckets, the profile cache, refresh de-duplication) is per copy.

The same app also builds into one container (multi-stage Dockerfile, non-root, healthcheck on `/healthz`) for a
single server behind Caddy, where that state is shared. See `DEPLOY.md`.

## Signing out

`features/sign-out.ts` flushes the editors, warns about drafts, ends the session, tells other tabs over a
`BroadcastChannel`, then stops the sync engine and deletes the database (D-063).
