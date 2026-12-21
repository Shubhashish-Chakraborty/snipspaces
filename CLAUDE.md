# CLAUDE.md - SnipSpaces

SnipSpaces is a browser-based, VS Code-style workspace for GitHub Gists. Users sign in with GitHub, see their gists in an explorer tree, edit them in a Monaco editor with tabs, and everything is cached locally so the GitHub API limit is never a problem.

This file is the standing rulebook. The full product spec lives in `../BUILD_PROMPT.md`, in the parent folder of this repo. That parent folder is deliberately not git-tracked: it holds the spec and anything else that must never be committed. Do not copy the spec into the repo (see `docs/DECISIONS.md` D-001). If this file and the spec ever disagree, stop and ask the human.

The product was renamed from "Gistory" to **SnipSpaces** after the spec was written (decided by the human, `docs/DECISIONS.md` D-045). Wherever the spec says Gistory / `gistory`, read SnipSpaces / `snipspaces`. The local folder keeps the old name.

## Commands (keep this section accurate when scripts change)

```
pnpm install          # install all workspaces
pnpm dev              # web (Vite, :5173) + api (Hono, :8787) together; web proxies /api to the api
pnpm dev:mock         # same, with MOCK_GITHUB=true (no GitHub credentials needed)
pnpm typecheck        # tsc --noEmit across all workspaces (+ root e2e/config files)
pnpm lint             # eslint (zero warnings) + prettier --check
pnpm format           # prettier --write
pnpm test             # vitest (unit + component)
pnpm e2e              # builds, then playwright against the production build + mock GitHub
                      # (first time: pnpm exec playwright install chromium)
pnpm build            # production build of web (vite) + api (esbuild bundle) + Cloudflare headers file
pnpm check            # typecheck + lint + test + build + Worker bundle check (before every commit to main;
                      # Cloudflare runs it before deploying)
pnpm e2e:cloudflare   # the browser tests on the Cloudflare Workers runtime, with the mock GitHub
pnpm check:licenses   # dependency license policy (license-exceptions.json); runs in CI
```

## Repository map

```
apps/web/         Vite + React + TypeScript SPA (the workspace UI)
apps/api/         Hono server: OAuth, GitHub proxy, static hosting in production
packages/shared/  zod schemas, shared types, description-convention parser, secret-scan rules
docs/             ARCHITECTURE.md, API_NOTES.md, SETUP.md, DEPLOY.md, KEYBINDINGS.md, DECISIONS.md, QUALITY.md
wrangler.jsonc    the live site (Cloudflare Workers); Dockerfile + docker-compose.yml for your own server
```

## Non-negotiable rules

### Security

- The GitHub access token must never reach browser JavaScript. It lives only in an encrypted, httpOnly cookie handled by `apps/api`. The browser talks to `/api/github/*`, never to api.github.com.
- Never log tokens, cookies, Authorization headers or gist content. Redact in pino config and test the redaction.
- Every proxy route is allowlisted by method and path pattern. Anything else returns 404. No open proxying, no user-controlled hosts (SSRF).
- All non-GET requests require the CSRF header and a matching Origin.
- Markdown or any user content is rendered only through a sanitizer. No raw `dangerouslySetInnerHTML`.
- The server calls GitHub and, for the contact form only, Resend. The form is public: keep its recipient fixed by configuration, keep its limits, and never log or store what people send (D-072).
- No third-party scripts, trackers or fonts loaded from CDNs. CSP must stay strict.
- Secrets live in `.env` (git-ignored) or, live, in Cloudflare's dashboard. Only `.env.example` is committed. Validate env with zod at boot and fail fast.
- Cloudflare's invocation logs stay off (they record query strings), and `logger.ts` imports `pino/pino.js`, never `pino` (the browser build does not redact) (D-061).

### GitHub API etiquette (the project's core promise is "never hit the limit")

- One serial queue for all REST calls. No concurrent API requests. At least 1 second between write requests.
- Always send `If-None-Match` with the stored ETag on cacheable GETs. A 304 on an authorized request is free.
- Read `x-ratelimit-*` and `retry-after` on every response and obey them. Never retry in a tight loop.
- Background work (hydration, revalidation) pauses when remaining quota is low. User actions always go first.
- Prefer `raw_url` content fetches (via `/api/raw`) over per-gist API calls for hydration.
- Do not assume API behavior. Verify against the live docs or a real response, and record findings in `docs/API_NOTES.md`.

### Product facts that are easy to get wrong

- Gist visibility (public/secret) is set at creation only. The update endpoint takes `description` and `files` only. The UI shows visibility read-only and offers "Duplicate as public/secret".
- Secret gists are NOT private. Anyone with the URL can read them. Every place the UI says "secret" must make that clear.
- Every save creates a revision in the gist's history. Local drafts autosave instantly to IndexedDB; remote save is explicit (Ctrl/Cmd+S) by default.
- The list endpoint returns file metadata only, not content.
- Gists are flat. Folders are virtual: a `[[Folder/Sub]]` marker at the start of the description, parsed by `packages/shared`. Nothing else in a description (`/`, `-`) may be read as structure (D-074, which replaces the spec's convention).

### Branding and legal

- Product name: SnipSpaces. Do not use the GitHub logo, Octocat, the VS Code logo or the words "VS Code" / "Visual Studio Code" in UI, domain, repo name or marketing copy. "for GitHub Gists" as plain descriptive text is fine.
- Footer states: "SnipSpaces is not affiliated with GitHub or Microsoft."
- The Privacy and Cookies pages describe what the code does. Change them in the same commit as anything that alters what is stored, logged or sent (D-064).
- Icons: `@vscode/codicons` (verify license, attribution required if CC BY) for the UI, and `material-icon-theme` (MIT) for file types only, via `lib/file-icons.ts`; never ship the logos excluded in `file-icons.plugin.ts` (D-058). Keep a generated third-party licenses page.
- Only MIT / Apache-2.0 / BSD / ISC dependencies unless the human approves otherwise. CI checks this.

## Code conventions

- TypeScript strict everywhere (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`). No `any` without a justifying comment. Validate every external payload (GitHub responses, env, cookies) with zod.
- Functional React with hooks. Small components. State: Zustand for UI state, Dexie for persisted data, no global mutable singletons outside the sync engine and rate limiter.
- Data flow: UI reads from IndexedDB (`useLiveQuery`), the sync engine writes to it. Components never call fetch directly.
- Errors: typed error classes, error boundaries, user-facing toasts with actionable text. No swallowed errors.
- Accessibility is a requirement, not polish: keyboard-complete tree and tabs, visible focus, ARIA roles, contrast >= 4.5:1, `prefers-reduced-motion`.
- The live server runs as many short-lived copies (Cloudflare Workers): never rely on memory surviving between requests or being shared, and never await a promise another request created (D-060).
- Keep API handlers on web-standard APIs (fetch, Web Crypto, Request/Response) so the server stays portable to Cloudflare Workers later. No Node-only APIs inside handlers unless isolated behind an adapter.
- Imports: absolute alias `@/` in web. No circular dependencies. No barrel files that hide cycles.
- Formatting: Prettier. Lint: ESLint with typescript-eslint, react-hooks, jsx-a11y. Zero warnings policy.
- `apps/api` and `packages/shared` run as TypeScript directly under Node in dev: use explicit `.ts` extensions on relative imports and erasable-only syntax (no enums, no parameter properties).
- Function members of interfaces use property syntax (`load: () => Promise<void>`), not method syntax (lint: unbound-method).
- Anything that sends file content to GitHub goes through `lib/sync/engine.ts`, which runs the secret check. Never call the GitHub client's write methods from outside `lib/sync` (D-049).
- Never overwrite a remote version the user has not seen: conflicts are resolved by passing the reviewed `updated_at` (D-047).
- In dialogs, mark the safe choice `data-autofocus`; Enter must never do the risky thing.
- Changing a color (shell or editor theme) means checking 4.5:1 against every background it appears on (D-050).
- Do not loosen the CSP to make something work. E2E fails on any CSP violation; find a CSP-compatible approach and record it in `docs/DECISIONS.md` (see D-021, D-024). The exceptions are inline styles, because Monaco requires them (verified, D-030), and https images for the Markdown preview (D-069). Scripts stay `'self'` with no inline code and no eval.
- Global keyboard shortcuts are handled only in `apps/web/src/features/shortcuts.ts`; never bind the same keys again inside Monaco. E2E must not fake the user agent by default (no Playwright device presets) (D-043); only tests that check another OS's editor defaults, without keyboard shortcuts, may set one (D-044).
- Never import `apps/web/src/features/editor/monaco/*` from eagerly loaded code: it would pull Monaco (about 1 MB gzip) into the main bundle. Load it only through `React.lazy` (D-038).
- Dependencies: justify each new one in the PR description or commit body. Prefer fewer, well-maintained packages. Pin via lockfile, use `pnpm audit` in CI.

## Testing

- Test keyboard flows with real key presses: `fill()` focuses the field itself and hides focus bugs (D-059).
- Unit: description parser, secret scanner, rate limiter, sync reconciliation, cookie crypto, proxy allowlist. These need thorough tests including edge cases.
- Component: explorer tree, tabs, command palette, dialogs.
- E2E (Playwright, against mock GitHub): login, load gists, open file, edit, save, conflict, create, delete, search, rate-limit banner. Every test fails on an uncaught page error or a CSP violation.
- A bug fix starts with a failing test.

## Git workflow

- Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`, `test:`, `refactor:`).
- Small, focused commits. Work phase by phase as defined in `../BUILD_PROMPT.md`; do not start the next phase while `pnpm check` fails.
- Never commit `.env`, tokens, or fixtures containing real gist data.

## Working agreement

- Read `../BUILD_PROMPT.md` before starting. Write `docs/ARCHITECTURE.md` and `docs/DECISIONS.md` first, then build.
- Decide small things yourself and record them in `docs/DECISIONS.md`. Ask the human only when blocked (credentials, legal, product tradeoffs the spec does not cover).
- When you finish a phase, report: what was built, what was verified (commands run and results), what was skipped and why, and any assumption from the spec that turned out wrong.
- Keep this file current. If you add a convention or command, update it in the same commit.
