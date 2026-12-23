# Decisions

Small decisions made during the build, with the reason. Newest at the bottom. "Spec" means `BUILD_PROMPT.md`,
which lives in the untracked parent folder of this repo (see D-001).

## D-001 Repository layout

The git repository is the `gistory/` folder (the local folder kept the old product name, see D-045). Its parent is deliberately untracked and holds `BUILD_PROMPT.md`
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
the file content (API_NOTES.md). SnipSpaces uses that sha as `contentKey` (fallback: `updatedAt + filename` when a URL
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

`SESSION_SECRET` must decode to ≥32 bytes. Keys: HKDF-SHA256(secret, salt = "snipspaces", info = "snipspaces/<purpose>/v1")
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

`TRUST_PROXY=true` (`DOCKER_TRUST_PROXY` for Compose behind Caddy) makes the limiter key on the first `X-Forwarded-For` hop;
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
`DELETE /applications/{client_id}/grant`, which removes SnipSpaces from the user's authorized apps entirely (all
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

## D-029 GitHub rejects OAuth App names starting with "Gist" (resolved by D-045)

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

## D-030 Inline styles are allowed for Monaco (spec-sanctioned CSP exception)

Verified in a real browser: with `style-src 'self'`, opening one file produced 210 CSP violations. Monaco
injects `<style>` elements and renders every line as HTML with `style=""` attributes, and it has no nonce
support. The spec allows inline styles "only if Monaco/Tailwind truly require it", so the CSP now has
`style-src 'self' 'unsafe-inline'`. A per-request nonce was rejected: it cannot cover the `style=""` attributes
Monaco renders, and a cached offline shell (Phase 3 PWA) would serve a stale nonce. Inline styles cannot run
code. Scripts stay `script-src 'self'` with no inline scripts and no eval, and tests assert that.

## D-031 Favorites shows your own starred gists

`GET /gists/starred` also returns other people's gists. v0.1 only flags and shows your own; showing others'
gists needs read-only handling everywhere (no save, no rename) and is deferred.

## D-032 New gists and new files stay local until saved

GitHub rejects empty file content (assumption, API_NOTES.md), so "New Gist" creates a local-only gist
(`local-…` id) with an empty draft file; the first save with content creates it on GitHub and every open tab
is remapped to the real id. A gist deleted on GitHub while you have drafts shows "Deleted on GitHub" with
"Keep as Local Draft" (becomes a new local gist) or "Discard".

## D-033 Settings and UI state live in localStorage

Settings, theme, explorer expansion and panel sizes are small, synchronous to read (no flash on first paint)
and per-device. Synced data, drafts and open tabs stay in IndexedDB as the spec requires.

## D-034 Modals use the native `<dialog>` element

It gives focus trapping, Escape handling and the top layer without a library, and injects no styles.

## D-035 Raw hydration is paced; server flood limits got headroom

E2E showed hydration (about 300 raw files) exhausting the server's per-IP bucket (300 burst, 30/s); the
resulting 429s paused the raw queue for 30 s, and a file being opened waited behind the pause. The raw queue
now starts at most one request per 50 ms (≤ 20/s, concurrency 4) and the server limits are 600 burst / 60 s⁻¹.
Opening a file jumps the raw queue ("urgent").

## D-036 The explorer tree uses aria-activedescendant

With virtualization, rows outside the viewport do not exist, so roving tabindex would lose focus. The tree
element keeps focus and points `aria-activedescendant` at the active row, which is scrolled into view.

## D-037 Component tests replace the virtualizer

jsdom has no layout, so TanStack Virtual measures a 0 px viewport and renders nothing. The test setup swaps in
a stand-in that renders every row; real virtualization is covered by the Playwright suite.

## D-038 Monaco is one lazy chunk; languages and workers load on demand

The editor chunk (`MonacoEditor-*.js`, 4.1 MB / 1.04 MB gzip) loads only when a file opens. Language
grammars register lazily (a grammar loads when a file of that language opens). Bundled workers: editor, JSON,
CSS, HTML, TypeScript (the TS worker is 7 MB uncompressed and only loads for .ts/.js files). Trimming the
feature set is part of the Phase 3 performance pass. Eager code must never import `features/editor/monaco/*`.

## D-039 DOMPurify override

`pnpm audit` flags `dompurify < 3.5.0` (GHSA-hrxw-jjj6-2g2j, GHSA-qm7q-q8h9-jg8q), declared by
`monaco-editor`. Monaco imports its own vendored copy (`esm/vs/base/browser/dompurify`, 3.4.17) and never uses
the affected `SAFE_FOR_TEMPLATES` mode, so SnipSpaces is not exposed. A pnpm override lifts the unused npm copy to
`>=3.5.1` so the CI audit stays meaningful. Revisit when Monaco updates its vendored copy.

## D-040 Phase 1 conflict flow is a dialog (superseded by D-047)

On save, a conditional `GET /gists/{id}` (free 304 when unchanged) detects remote changes; the dialog offers
Keep Mine (overwrite), Take Theirs (discard drafts) or Cancel. The side-by-side diff editor is Phase 2.

## D-041 One save = one PATCH = one revision

Saving sends every changed file of the gist (drafts that differ from the cached content) in a single PATCH,
so a multi-file edit creates one revision. Writes are spaced at least 1 s apart by the governor.

## D-042 Full reconcile reuses cached page ids

Each list page's ETag is stored with the ids it contained. A full reconcile (manual refresh, or every 6 h)
revalidates every page; pages that answer 304 (free) reuse their stored ids, so a reconcile of an unchanged
library costs no quota at all.

## D-043 One owner per shortcut, one save per gist at a time (bug found by CI)

Ctrl/Cmd+S was registered twice, globally and inside Monaco, so one key press saved twice. For a new gist that
created **two gists on GitHub**. Local e2e missed it because Playwright's `devices['Desktop Chrome']` fakes a
Windows user agent on every host: on a Mac, Monaco bound Ctrl+S while the test pressed Cmd+S. CI (Linux) caught it.

- `features/shortcuts.ts` is the only handler of global shortcuts; it stops propagation and ignores key repeat.
- The engine runs saves of one gist one after another, so no other double trigger (autosave plus Ctrl+S,
  context menu) can create or patch twice.
- Text typed while a new gist is being created moves to the new gist (it used to be discarded).
- E2E no longer uses a device preset, so the browser reports the real operating system.

## D-044 Same final-line number on every OS (Linux-only contrast failure)

Monaco's `renderFinalNewline` defaults to `'dimmed'` on Linux and `'on'` elsewhere; dimmed is 40% opacity and
fails the 4.5:1 contrast rule. The editor now sets `'on'`. The failure showed up in CI once e2e stopped faking a
Windows user agent (D-043). Two e2e tests deliberately present as Linux and run axe on an open editor in both
themes, so OS-specific editor defaults are caught on any developer machine.

## D-045 Product renamed from Gistory to SnipSpaces (2026-12-07, decided by the human)

Reasons: D-029 (no OAuth App could be named "Gistory") and a third-party "GIST" mark. "SnipSpaces" contains
neither "Git" nor "Gist". Known and accepted: a small iOS code snippet manager is called "Snipspace"; keep the
name paired with "for GitHub Gists", and get legal advice before registering a mark. This was a web search, not a
trademark clearance.

Renamed: UI copy, page title, workspace packages (`@snipspaces/*`), cookies (`snipspaces_session`,
`snipspaces_oauth`), CSRF header (`x-snipspaces-csrf`), cookie key derivation labels, IndexedDB database,
localStorage keys, editor themes, log service name and `User-Agent`. No data migration (pre-launch, one user):
signing in again is required, settings start from defaults and the cache refills from GitHub. The old `gistory`
IndexedDB database stays in the browser until site data is cleared. The local folder keeps its old name.

## D-046 Search is a plain scan in a worker, not MiniSearch (spec deviation)

The spec names MiniSearch. A term index cannot do what the editor's search does (mid-word matches such as
`.bar(`, Match Case, Whole Word, Regex), so it could only pre-filter, and wrongly. A linear scan over the cached
files is exact and fast enough: on 5,000 generated files (21 MB) a query takes 6–45 ms (worst case: a word in
every file). No index to build or keep in step, and one dependency fewer. Results are grouped by file, each
labelled with its gist and folder (a gist's files are adjacent). The worker reads IndexedDB itself and reloads
only after Dexie table hooks report a change; a query that runs over 5 s (runaway regex) restarts it.

## D-047 A conflict is about the files you edited, and only a reviewed version can be overwritten

Supersedes the Phase 1 dialog (D-040). As the spec says, a save first compares the gist's `updated_at` with the
draft's base. When it differs, only drafted files whose content version (blob sha) also changed count as
conflicts: our own rename, move, delete or description edit, and remote edits to _other_ files, no longer raise
false conflicts (the PATCH only contains drafted files, so those remote edits are untouched). The editor passes
the version it is showing, so typing on top of a not-yet-refreshed text is still caught. In the conflict view
("Theirs" against "Mine"), saving carries the `updated_at` the user saw; if GitHub has moved again, nothing is
written and the new version is shown. Phase 1's "force" flag is gone.

## D-048 Rename sends no content

Renaming a file with unsaved changes used to send them in the same PATCH, without conflict or secret checks.
Now rename only renames; the unsaved text moves to the new name and is saved normally.

## D-049 Where the secret check lives and how it behaves

The sync engine runs it before every request that carries content (save, create, duplicate), so no path can
skip it. "Save anyway" remembers SHA-256(rule, visibility, secret): dismissing on a secret gist does not cover
a public copy. The dialog focuses **Cancel** (Enter must never publish), needs a checkbox for public gists,
and never shows the secret. Auto save never opens it; it pauses with a notification. Rules: the formats the
spec lists plus a low-confidence assignment rule; test samples are assembled at run time so no secret-shaped
literal is committed (GitHub push protection).

## D-050 Syntax and diff colors are adjusted for contrast

Several built-in Monaco token colors are below 4.5:1 (7 in the light theme, 9 in the dark), which affected some
file types since Phase 1, and its diff highlight drops text to about 2.5:1. Our themes replace the failing
colors with same-hue ones and use faint diff backgrounds with an outline around changes; every token color was
checked by computation against the editor, inserted and removed backgrounds.

## D-051 Timeline

GitHub's history is per gist, so the list shows the gist's revisions (its +/- counts cover all files) for the
file on screen. It is closed by default and costs nothing until opened; the list is revalidated with its ETag
only after the gist changes; revision contents are cached forever and removed when the gist is deleted.

## D-052 Diff editor lifecycle

Monaco throws if a diff editor's models are disposed while its worker is still diffing them ("no diff result
available"), and its gutter toolbar updates after disposal. Models are disposed 6 s after the editor (Monaco
gives up on a diff after 5 s), and the gutter menu is off. E2E now fails on any uncaught page error.

## D-053 Markdown preview

`react-markdown` + `remark-gfm` + `rehype-sanitize`. Raw HTML is shown as text rather than rendered. No remote
images (no third-party requests; the CSP blocks them): images appear as links the user may open. Relative and
in-page links are plain text.

## D-054 Moving gists between folders

Folders exist only in the description, so a move rewrites the folder path there (with Undo). Two cases are
handled explicitly: an untitled gist takes its first filename as title (otherwise the folder name would be read
as the title), and a title containing a link cannot be in a folder (the convention ignores `/` in text with
`://`), so the move is refused with an explanation. Drag and drop is mouse-only; keyboard users use "Move to
Folder…" from the palette or context menu. Tree rows are positioned with `top`, not `transform`, because
dnd-kit measures rows ignoring transforms.

## D-055 Picker and dialogs

The command palette, Quick Open and language picker are one native `<dialog>` around `cmdk`, with our own
ranking (top 50 rendered) and our own selection so Enter always runs the first result shown. Dialogs focus the
element marked `data-autofocus`; a dialog replaced by another resolves as cancelled.

## D-056 Small module-level registries

`CLAUDE.md` limits global mutable singletons to the sync engine and rate limiter. Three small registries of
function handles and timers live at module level anyway, because they connect React views to code outside them
and hold no app data: the editor bridge (go to line, reveal, language), the draft flushers (from Phase 1) and
the per-gist auto-save timers. App state stays in Zustand, persisted data in Dexie.

## D-057 Markdown preview is its own tab (replaces the side-by-side split, asked for by the human)

Ctrl/Cmd+Shift+V, "Open Markdown Preview" in the file's context menu and palette, and the button above a Markdown file
all open a "Preview name.md" tab next to it; the same keys (or "Show Source") go back. It shows the unsaved
text. Ctrl/Cmd+Shift+V is the browser's "paste as plain text", so it is taken over only while a Markdown file
or its preview is on screen and the focus is not in a text field (the code editor pastes plain text anyway).

## D-058 File icons: Material Icon Theme

Asked for by the human. MIT (`material-icon-theme`), used as data: `apps/web/file-icons.plugin.ts` turns its
name and extension table into `virtual:file-icons` and serves the SVGs from our own origin, versioned and
cached forever; only icons on screen are downloaded. The VS Code, Visual Studio and GitHub Copilot logos are
left out (those files get the next match or the plain file icon). The other marks are their owners'
trademarks, used only to label file types: include this in the legal review. The licence text ships next to
the icons. Folder, gist, diff and preview icons stay Codicons, and gist rows keep the lock/globe; Quick Open
and search results show the file icon first and visibility after the path. Phase 3's offline cache must cover
the icons.

## D-059 A picker must focus its own input (bug reported by the human)

`showModal()` focuses the first focusable element, which was cmdk's wrapper: typing went nowhere until an
arrow key moved focus. The tests missed it because `fill()` focuses the field itself. The palette now focuses
the input and closes the dialog while it is still in the document, so focus returns to the editor.

## D-060 Hosting: Cloudflare Workers (spec deviation, decided by the human)

The spec planned one VPS with Docker. The human wanted free hosting with no server or card, and chose Cloudflare
Workers on the free plan at `snipspaces.shubhashish.workers.dev`. One Worker serves the built web app as static
assets and runs the unchanged Hono app for `/api/*` and `/healthz` (`wrangler.jsonc`, `worker.ts`); Cloudflare
Builds runs `pnpm check` and deploys every push to `main`. The Docker image, Compose file and Caddy example are
kept for running on one's own machine or server.

- Static files get their headers from a generated `_headers` file, built from the same list the server uses.
  Missing files are 404 (not `index.html`, which would then be cached as that file for a year).
- Source maps are not published. `APP_URL` is a variable in `wrangler.jsonc`; the three secrets live in the
  dashboard. Without them the API answers 503 with an explanation.
- The free plan allows 10 ms of CPU per request: request bodies over 256 KB are no longer parsed just to check
  that they are JSON (GitHub does). A 5 MB save costs about 10 ms on the development machine; only the live
  site can show Cloudflare's figure.
- The server runs as many short-lived copies: the sign-in rate limit and the profile cache are per copy (weaker
  and colder, not wrong). Token refresh de-duplication is per copy too: REST calls are sent one at a time, so
  only several tabs waking at once could collide.
- The browser tests also run on the Workers runtime (`pnpm e2e:cloudflare`, and in CI).
- Rejected: Cloud Run (needs a card, charges possible), Render and Oracle's free server (the human's choice),
  Pages (only needed for a subdomain the human dropped), Cloudflare Containers (paid plan).

## D-061 Logs on Workers

Bundlers pick pino's browser build, which silently ignores `redact`. `logger.ts` imports `pino/pino.js`, and
`scripts/check-worker-bundle.mjs` (part of `pnpm check`) fails if the bundle holds the wrong one; redaction was
also verified in the local Workers runtime. Cloudflare's own invocation log records request URLs with their query
strings (sign-in codes, raw file links), so it is off, and query strings are redacted in what remains.

## D-062 The raw route never refreshes the token (bug)

`/api/raw` refreshed an expiring token and then returned a response without the new cookie: the single-use
refresh token was spent and the user was signed out about a minute later. The route does not use the token, so it
now only checks that there is a session. This also removes the parallel refreshes hydration could cause.

## D-063 Signing out deletes this browser's copy (asked for by the human)

Gists, drafts, history, tabs and folder expansion are deleted on an explicit sign out (settings and theme stay).
If something is not on GitHub yet, a warning lists it first and Cancel is the default. The database is deleted
and closed, so a request still in flight cannot write it back, and other open tabs sign out too. An expired
session deletes nothing: drafts survive until the user signs in again.

## D-064 Legal pages

Privacy, Terms, Cookies and Licenses, for an operator in India, without the "needs legal review" label the spec
asked for (the human's decision; they have not had a legal review). Privacy and Cookies describe what the code
does: change them with the code. `/licenses.json` is generated from the installed production dependencies at
every build.

## D-065 Logo and smaller items

The human's "SS" mark is used for the tab icon, sign-in, welcome, legal pages and link previews (sizes generated
from their 2000 px files in `public/brand`). The status bar's notification bell did nothing and is removed. The
sign-in screen now says SnipSpaces stores none of your gists on a server (logs exist, so "nothing" was too much).

## D-066 Offline support and the offline app shell are postponed (decided by the human)

Both are Phase 3 items in the spec. Notes for building them later are kept outside the repository, in the
parent folder's `DOCS/FUTURE_BUILD.md`.

## D-067 Firefox is tested on Linux

Playwright's Firefox does not start on the development machine's macOS ("Could not find profile folder"), so
its run was done in a temporary Linux container. WebKit and Chromium run natively.

## D-068 Contact page (asked for by the human)

`/contact` names the developer, with email, their links and prefilled subjects; the footer's "Contact" goes
there instead of opening a mail program. Details live in `components/contact/profile.ts` (links without an
address are not shown); the photo is `public/team/developer.jpg`, with initials until it exists. No company
logos: link icons are generic (the GitHub mark is not allowed).

## D-069 Images and raw HTML in the Markdown preview (supersedes part of D-053; asked for by the human)

Raw HTML is now rendered, through `rehype-sanitize` (GitHub-like allow list, without `picture`/`source`), so
GitHub's pasted `<img ...>` tags work. Images over https that GitHub hosts (`github.com`, `gist.github.com`,
`*.githubusercontent.com`) load by themselves; any other site's image is a button until clicked, because that
site would learn the reader's IP address. Relative and http images are not shown; no referrer is sent. To allow
this, the CSP's `img-src` is now `'self' https: data:`: the click rule is enforced by the app, not the CSP.
Pasting and uploading images is postponed (`DOCS/FUTURE_BUILD.md` in the parent folder).

## D-070 Ctrl/Cmd+Shift+V never pastes (bug reported by the human; replaces the rule in D-057)

The key was claimed only with a Markdown file on screen, so in other files the browser's "paste as plain
text" put the clipboard into them. It is now always claimed inside the workspace, in editors and text fields
alike, and does nothing when there is nothing to preview. Ctrl/Cmd+V pastes as before. Matched by key position
or letter, for layouts where V sits elsewhere.

## D-071 The explorer follows the editor (bug reported by the human)

Only the other direction worked: a row already on screen got a faint background. Now every opening of or
switch to a tab expands the file's folders and gist, selects the row and scrolls to it, without moving the
keyboard. A conflict view selects its gist. A row hidden by the filter box or by another view is shown when it
can be; the filter is never cleared. The selected row has its own, clearer colour when the tree is not focused.

## D-072 Contact form, mailed through Resend (asked for by the human)

`/contact` sends to `POST /api/contact`, which mails the owner with Resend (`RESEND_API_KEY` secret,
`CONTACT_TO` variable). Free, and without a domain Resend delivers only to the account's own address, which is
the case here; Resend calls that mode testing, so verify a domain there once one is bought (and change the
sender in `contact/route.ts`). The route needs no sign-in: it accepts only our own page (CSRF header and
Origin), limits each address to 5 messages and then one every two minutes (per running copy), drops bot
submissions caught by a hidden field, and never stores or logs a message or address. When sending fails the
text stays in the form and can go by the visitor's mail program. If spam appears, add Cloudflare Turnstile.
Cloudflare's own email sending needs a domain on Cloudflare: reconsider it then.

## D-073 Gists are listed newest created first (asked for by the human)

Inside each folder (folders stay on top, A to Z) gists are ordered by the date they were created, newest first, and
editing one never moves it. A button above the list also offers "Last updated" and "Name (A to Z)"; the choice is
the setting `explorerOrder`. It replaces `explorerSort`, whose saved value was the old default "name" for anyone
who had changed any setting, so the new default reaches them too (a deliberate "last updated" had to be chosen
again). Files inside a gist stay A to Z: GitHub dates only whole gists.

## D-074 Folders only from an explicit marker (bug reported by the human; replaces the spec's convention)

The spec read every `/` in a description as a folder path and hid the text after `-` as "notes". Descriptions
written on github.com are ordinary sentences, so "germany/italy/france" or "CI/CD" turned into nested folders,
and no guessing can tell those from a real path. A description is now `[[Folder/Sub]] any text #tags`: only the
marker at the very start makes folders, the rest is the name, shown as written. Tags are still the trailing
`#words`, but need a letter, so "issue #42" stays text. The New Gist and edit windows have separate Folder and
Description boxes, so nobody types the marker. Old-style descriptions are not converted (that would mean
guessing, and writing to every gist); they show at the top level until a folder is set. Cached gists are re-read
once by a database upgrade (version 2), because unchanged gists are never fetched again.

## D-077 The live address is snipspaces.dev (2026-12-23, decided by the human)

Registered free for a year through the GitHub Student Developer Pack at Name.com; DNS is on Cloudflare. It
replaces the `workers.dev` address of D-060. Sign-in and the Origin check accept one address only (`APP_URL`), so
the old one could no longer sign in or save: the Worker now forwards its pages to the same path on `APP_URL`.

- The redirect is a 301 for search engines but `no-store`, so browsers forget it: if the domain is ever given up,
  the app can move back to `workers.dev`.
- API calls are not forwarded: a page still open on the old address gets the normal "reload the page" answer.
- `/` now runs the Worker before the static files, or the old front page could not be forwarded. Other pages
  already did; scripts, styles and images are still served without it.
- Drafts and settings do not move: browsers keep them per address. People were to save to GitHub first.
- The Custom Domain is managed in the dashboard. Do not add `routes` to `wrangler.jsonc` without listing it there.

## D-075 The browser tab shows the open file (asked for by the human)

While the workspace is open the tab title is `<file> · <gist name> | SnipSpaces`, with "●" first when the file
has unsaved changes, "Preview …" and "Diff …" for those tabs, "Conflict · …", and "Settings | SnipSpaces".
Welcome or no open tab keeps the normal title from `index.html`, which is also restored when the workspace
closes. The file name comes first because browsers cut the end off. Folders are left out (the explorer shows
them, and the title would grow long); the gist name is cut at 50 characters. The title is only set in the
visitor's own browser: nothing is sent, so Privacy needs no change (the browser's history keeps titles locally,
as for any site). Logic: `lib/page-title.ts`; wiring: `features/use-page-title.ts`.

## D-076 Christmas and New Year touches, on a timer (asked for by the human)

For 20 December to 3 January (the visitor's own calendar days) the sign-in page and the Welcome screen get
twinkling lights, a greeting with a Close button ("Merry Christmas, and happy coding! - Shubhashish" until the 26th,
then "Happy New Year 2027 …"), falling snow, a hat on the logo, and on 31 December and 1 January one burst of
confetti per page load. All of it is in `features/festive/`; the dates are constants at the top of `season.ts`,
and outside them it turns itself off. To switch it off: `FESTIVE_ENABLED = false`; to remove it: delete the
folder and the `Festive` / `festive` uses. Rules kept: plain canvas and CSS only (no files or scripts from
elsewhere, CSP unchanged), no sound (browsers block it and it surprises people), `pointer-events: none` except
the Close button, nothing over the editor or other screens, and no snow, confetti or twinkling under
"reduce motion" (the greeting stays, still). Close hides only the greeting (the lights, snow and hats stay for the whole season), and only until the page is
loaded again: nothing is saved, so the Cookies page needs no line for it (the version that saved a note also
deletes it on load). The greeting drops in from the top with a bounce and then floats; closing lifts it away
(both skipped under reduce motion). The moving mouse blows wind: snow near it is pushed away, carried along
and spun clockwise (`stepFlake`), hard-blown flakes are drawn as streaks, and faint curling wisps trail the
cursor (`spawnWisps` / `stepWisp`; all unit-tested). The mouse is followed on the window, so the canvas stays
click-through. Cheap by design: at most 140 flakes and 36 wisps, three batched fills, the canvas size read only
when its parent resizes, the screen scale capped at 2x, and no drawing while the tab is hidden. Unit tests
turn the season off by default so they never depend on today's date.
