# Decisions

Small decisions made during the build, with the reason. Newest at the bottom. "Spec" means `BUILD_PROMPT.md`,
which lives in the untracked parent folder of this repo (see D-001).

## D-001 Repository layout

The git repository is the `gistory/` folder. Its parent is deliberately untracked and holds `BUILD_PROMPT.md`
and other material that must not be committed. `CLAUDE.md` originally said to keep the spec in the repo root;
the human placed it in the parent instead, so `CLAUDE.md` now points to `../BUILD_PROMPT.md`.

## D-002 Node version

Target Node 26 (current LTS "Lithium", 26.14.0 on 2026-12-06). `.nvmrc` = 26, Docker base `node:26`. `engines`
is `>=24` so a dev machine on a newer odd release (25.x was used to build Phase 0) still works. The API relies on
Node's built-in TypeScript type stripping in development, available unflagged since 23.6.

## D-003 TypeScript 6.0, not 7.0

`typescript@latest` is 7.0.2 (the native port), but `typescript-eslint@8.74` (latest) declares
`typescript >=4.8.4 <6.1.0`, and type-aware lint rules are part of the zero-warnings policy. Pinned to TypeScript
6.0.x. Revisit when typescript-eslint supports 7.

## D-004 ESLint 9, not 10

`eslint@latest` is 10.x, but `eslint-plugin-jsx-a11y@6.10.2` (latest) peers on `eslint ^3 ... ^9`. jsx-a11y is
required by `CLAUDE.md`, so ESLint is pinned to 9.x.

## D-005 pnpm 11 via `packageManager`

`packageManager` pins **pnpm 11.29.0**, and older pnpm installs switch to it automatically. `pnpm@latest` is 12.x,
but pnpm 12 ships as a native binary that installs itself in a postinstall step, which pnpm 10's version switcher
does not run (`spawnSync ... ENOEXEC`). Moving to 12 means installing it globally on every machine and in CI;
deferred until that is worth it. Build scripts are opt-in (`allowBuilds` in `pnpm-workspace.yaml`: only esbuild).

## D-006 API runs TypeScript directly in dev, bundled for production

Dev: `node --watch src/server.ts` with native type stripping (no tsx/ts-node). This requires erasable-only syntax
(`erasableSyntaxOnly`: no enums, no parameter properties) and explicit `.ts` extensions on relative imports in
`apps/api` and `packages/shared`. Production: esbuild bundles `apps/api` (including `packages/shared`) into one
ESM file, so the Docker image needs no TypeScript tooling.

## D-007 Mock GitHub behind an upstream-fetch seam

All GitHub traffic (REST, OAuth, raw) goes through one `UpstreamFetch` function. Mock mode routes requests to an
in-process Hono app by host. Handlers, cookies, CSRF, the allowlist and the login redirect flow are exercised
unchanged in tests and e2e. The mock's authorize page is plain HTML with two links (no scripts) so it satisfies CSP.

## D-008 Content cache key is the blob sha (spec deviation)

The spec defines `contentKey = updatedAt + filename`. Verification showed `raw_url` embeds the **git blob sha** of
the file content (API_NOTES.md). Gistory uses that sha as `contentKey` (fallback: `updatedAt + filename` when a URL
has no sha). Benefit: when one file of a multi-file gist changes, the unchanged files are not refetched, and raw
URLs with a sha are safe to cache as immutable.

## D-009 Pagination from `Link` uses page numbers only

`Link` URLs are absolute and canonicalized (e.g. `/user/583231/gists`). The client extracts `page`/`per_page` and
calls `/api/github/gists?page=n` itself. The proxy never follows a URL supplied by a response or a client.

## D-010 GitHub API version `2026-03-10`

Chosen over `2022-11-28` (sunset 2028-03-10). Its breaking changes that touch us are harmless: `history`/`forks`
dropped from gist objects (unused) and `rate` dropped from `/rate_limit` (we read `resources.core`). Configurable via
`GITHUB_API_VERSION`.

## D-011 Cookie format and key derivation

`SESSION_SECRET` must decode to ≥32 bytes. Keys: HKDF-SHA256(secret, salt = "gistory", info = "gistory/<purpose>/v1")
→ AES-256-GCM, so the session and OAuth-state cookies never share a key. Cookie value: `v1.<base64url iv>.<base64url
ciphertext+tag>`, 96-bit random IV per seal. The sealed payload carries its own issued-at and expiry, checked after
decryption, so a stolen old cookie cannot outlive its purpose even if the browser keeps it. Rotation: seal with the
current key, open with current then previous.

## D-012 No `offline_access` by default

An OAuth App configured for expiring tokens already returns a refresh token, and from 2027-01-05 new OAuth Apps only
issue expiring tokens. Requesting `offline_access` would force expiring tokens on apps that opted out and adds a
scope to the consent screen. The login screen promises "Only the `gist` scope", so we request exactly `gist`.

## D-013 Codicons license

`@vscode/codicons` is CC-BY-4.0 (icons/font). `CLAUDE.md` names this package explicitly and asks for attribution.
Attribution goes on the third-party licenses page and in the README. The license checker allows CC-BY-4.0 for this
package only.

## D-014 License policy enforcement

`scripts/check-licenses.mjs` reads `pnpm licenses list --json`. Production dependencies (what ships in the bundle or
the server image) must be MIT, Apache-2.0, BSD-2/3-Clause, 0BSD or ISC; anything else fails CI. Build/test tooling
that is not shipped but carries another license is listed in `license-exceptions.json` with a reason, and these
exceptions are flagged to the human for approval (see the Phase 0 report). 0BSD is treated as part of the BSD
family; it is strictly more permissive.

## D-015 Client IP for the limiter

`TRUST_PROXY=true` (set in docker-compose behind Caddy) makes the limiter key on the first `X-Forwarded-For` hop;
otherwise the socket address is used. Never trust the header by default.

## D-016 `GET /user` on session checks uses a conditional request

`/api/auth/session` must call `GET /user`. The server keeps an in-memory `{login → etag, user}` map and sends
`If-None-Match`, so repeated page loads cost nothing (authorized 304). Only public profile fields are kept.

## D-017 Phase 0 explorer is a placeholder

Phase 0 shows page 1 of the gist list read through `lib/api` to prove the mock and the proxy end to end. Phase 1
replaces it with the Dexie-backed, virtualized tree driven by the sync engine.

## D-018 Deferred (non-goals for v0.1)

Terminal, extensions/plugins, language servers beyond Monaco built-ins, mobile layout (a desktop-only notice shows
below 900 px), real-time collaboration, AI features, GitHub Enterprise Server, multiple accounts, gist comments,
HTML run/preview, embed generator, payments, analytics.

## D-019 Raw content is cached `private`, not `public` (spec deviation)

The spec says `Cache-Control: public, max-age=31536000, immutable` for sha URLs on `/api/raw`. The content can
come from a secret gist and the route requires a session, so a shared cache must never store it. We send
`private, max-age=31536000, immutable`: the browser still caches forever, no proxy or CDN does. Raw responses
are also forced to `text/plain; charset=utf-8` with `Content-Disposition: attachment` and a `sandbox` CSP, so
gist content can never render as a page on our origin.

## D-020 Colour contrast

All text/background token pairs are at least 4.5:1, for example (Dark+) `#cccccc` on `#252526` ≈ 10.4,
inactive tab `#a9a9a9` on `#2d2d2d` ≈ 5.9, muted `#9d9d9d` on `#252526` ≈ 5.6, status bar white on `#007acc` ≈ 4.5;
(Light+) `#3b3b3b` on `#f3f3f3` ≈ 9.8, muted `#616161` on `#f3f3f3` ≈ 5.6, warning `#8a6100` on `#f3f3f3` ≈ 5.0.
Inactive activity-bar icons use `#a6a6a6` (not the 40%-alpha white of the reference palette, which is about 3:1).
axe's `color-contrast` rule runs in e2e for both themes.

## D-021 Zod runs jitless in the browser

Zod 4 compiles object parsers with `new Function`, and even its capability probe is reported as a CSP violation
because the CSP has no `'unsafe-eval'`. The web app calls `z.config({ jitless: true })` before the first parse
(`apps/web/src/lib/zod-config.ts`). The server keeps JIT (no CSP applies to its own code).

## D-022 Dot segments are normalized before the allowlist sees them

WHATWG URL parsing (used by the Node adapter) resolves `..`, `%2e%2e` and similar before routing, so
`/api/github/gists/../user` arrives as `/api/github/user`. A traversal therefore lands only on a path that is checked
exactly like a direct request; it cannot reach anything the allowlist would refuse. The allowlist also rejects any
`%`, `.`, `\` or `//` in the sub-path. Tests cover both layers.

## D-023 "Revoke access" revokes the token, not the whole grant

As the spec says, `POST /api/auth/revoke` calls `DELETE /applications/{client_id}/token`. GitHub also offers
`DELETE /applications/{client_id}/grant`, which removes Gistory from the user's authorized apps entirely (all
tokens). That matches "revoke access" more literally. Kept as specified; flagged to the human.

## D-024 Radix menus are non-modal for now

Modal Radix overlays use `react-remove-scroll`, which injects `<style>` elements; the CSP (`style-src 'self'`) blocks
them. Phase 0 menus use `modal={false}` (no injected styles). Phase 1 must decide a CSP strategy for dialogs and
Monaco together (per-response style nonce in the served `index.html`, or avoiding injected styles); whichever is
chosen gets tested in a real browser with e2e failing on any CSP violation.

## D-025 `/api/raw` requires a session

It does not use the token, but without a session check this server would be an anonymous gist-content proxy.

## D-026 Session cookie also carries display name and avatar URL

So the UI can show who is signed in when `GET /user` is unavailable (rate limited, GitHub down). Only public profile
fields; cookie stays under 1 KB.

## D-027 Mock fixtures never reference real people

The mock user's avatar is a local `data:` SVG (an earlier draft pointed at a real GitHub avatar URL). Fixture
content is generated from templates; there is no real gist data in the repo. E2E checks that a session makes no
external requests.

## D-028 Script name `check:licenses`

`pnpm licenses` is a built-in pnpm command, so the policy script is `pnpm check:licenses`.

## D-029 GitHub rejects OAuth App names starting with "Gist" (open brand question)

Registering the OAuth App as `Gistory (dev)` fails with "Name should not begin with 'GitHub' or 'Gist'" (observed
2026-12-06). The dev app is registered as `Local Gistory (dev)`; nothing in the code depends on the app name.
Consequences for the brand, **to be decided by the human before public launch (Phase 3)**:

- The production OAuth App cannot be named "Gistory", so GitHub's consent screen will show a different name than
  the product, which can look untrustworthy.
- The rule suggests GitHub may object to third-party names that start with its product names. Whether "Gist" is a
  protected mark is unverified; check GitHub's trademark policy or get legal advice.
  Options: keep Gistory with a differently named OAuth App (e.g. "The Gistory App"), or rename the product to a name
  without "Gist"/"GitHub". Renaming is a find-and-replace today (UI copy, docs, User-Agent, cookie names) and gets
  more expensive later.
