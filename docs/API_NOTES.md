# GitHub API notes

Verified findings about the GitHub API that Gistory depends on. Each entry says **how** it was verified
(live docs read on a date, or a real response inspected) so nobody has to trust memory. Update this file
whenever a finding changes or a new endpoint is used.

Legend: ✅ verified · ⚠️ verified with caveats · ❓ not yet verifiable (needs a real token), assumption stated.

Verification date for everything below: **2026-12-06**.

## Auth (OAuth App web flow)

Source: docs.github.com `apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps`, `.../scopes-for-oauth-apps`,
`apps/creating-github-apps/authenticating-with-a-github-app/refreshing-user-access-tokens`, `rest/apps/oauth-applications`.

| Topic | Finding | Status |
|---|---|---|
| PKCE | Authorize accepts `code_challenge` + `code_challenge_method`. Only `S256`; "the `plain` code challenge method is not supported". Both marked "Strongly recommended" (optional), required as a pair. Challenge is a 43-char base64url SHA-256. | ✅ docs |
| `client_secret` at token exchange | Still listed as **Required** for the web flow. PKCE does not remove it (only the device flow drops the secret). Token exchange params: `client_id`, `client_secret`, `code`, `redirect_uri`, `code_verifier`. | ✅ docs |
| Token response | Form-encoded by default; JSON with `Accept: application/json`. Fields: `access_token`, `scope`, `token_type`, plus `expires_in`, `refresh_token`, `refresh_token_expires_in` for expiring tokens. | ✅ docs |
| Token-exchange errors | Not documented on the current page. Long-standing behavior: errors come back as **HTTP 200** with `{ error, error_description, error_uri }` (e.g. `bad_verification_code`, `incorrect_client_credentials`, `redirect_uri_mismatch`). The client treats any body with `error` as a failure regardless of status. | ❓ confirm on first real login |
| Callback denial | Not documented on the current page. Standard OAuth 2.0 (RFC 6749 §4.1.2.1): `?error=access_denied&error_description=...&state=...`. Callback handles any `error` param. | ❓ confirm on first real login |
| **Expiring tokens** | "Starting **January 5, 2027**, newly registered GitHub Apps and OAuth apps on GitHub.com will only support expiring user access tokens." Access token lifetime 8 h (`expires_in=28800`), refresh token 6 months (`refresh_token_expires_in=15897600`). | ✅ docs |
| `offline_access` scope | Exists. "Requests an expiring access token and a refresh token, even if your OAuth app is not configured to use expiring tokens." No extra consent prompt. | ✅ docs |
| OAuth App setting name | The OAuth App page links to "Activating optional features for OAuth apps" but the label was not visible in the fetched text. (For GitHub Apps it is "User-to-server token expiration".) | ❓ check in the OAuth App settings UI during setup |
| Refresh | `POST https://github.com/login/oauth/access_token` with `client_id`, `client_secret`, `grant_type=refresh_token`, `refresh_token`. Single use: "Once you use a refresh token, that refresh token and the old access token will no longer work." Invalid/expired refresh token returns `bad_refresh_token`. | ✅ docs (GitHub App page; OAuth App page says the same) |
| `gist` scope | "Grants write access to gists." No-scope tokens get read-only public info, so `GET /user` needs no extra scope. | ✅ docs |
| Revoke | `DELETE /applications/{client_id}/token`, **Basic** auth `client_id:client_secret`, body `{"access_token": "..."}`, success `204`, `422` on validation/spam. Do not send a Bearer header (it overrides Basic). | ✅ docs |
| Authorize extras | `allow_signup` (default true), `prompt=select_account`, `login` hint are supported. Not used in v0.1. | ✅ docs |

**Design consequences**
- Gistory requests `scope=gist` and handles both expiring and non-expiring tokens. Because new OAuth Apps registered
  after 2027-01-05 only get expiring tokens, the refresh path is a core path, not an edge case: it is tested against the mock.
- We do **not** add `offline_access` by default: an app configured for expiring tokens already gets a refresh token,
  and an app that is not still works with a non-expiring token. Recorded in DECISIONS.md (D-012).

## REST: gists

Source: docs.github.com `rest/gists/gists` (identical content for `?apiVersion=2026-03-10`), plus real responses.

| Topic | Finding | Status |
|---|---|---|
| List (`GET /gists`) | Params `since` (ISO 8601, "updated after"), `per_page` (max 100, default 30), `page`. Status 200/304/403. | ✅ docs |
| List payload | **Real response inspected** (public `GET /users/{user}/gists`, same base-gist schema): file objects are `{ filename, type, language, raw_url, size }`. **No `content`.** Top-level keys: `comments, comments_enabled, comments_url, commits_url, created_at, description, files, forks_url, git_pull_url, git_push_url, html_url, id, node_id, owner, public, truncated, updated_at, url, user`. | ✅ real response |
| List sort order | Not documented for `/gists` (only `/gists/public` says "most recently updated"). Real response was ordered by `updated_at` descending. We sort locally anyway and never rely on server order for correctness. | ⚠️ observed, undocumented |
| `Link` header | Absolute URLs, and for user gists the path is canonicalized (`https://api.github.com/user/583231/gists?per_page=3&page=2`), **not** the path we requested. The client must extract only `page`/`per_page` from `Link` and rebuild the request itself; never follow the URL verbatim through the proxy. | ✅ real response |
| **`raw_url` shape** | `https://gist.githubusercontent.com/{owner}/{gistId}/raw/{sha}/{filename}`. | ✅ real response |
| **`raw_url` sha** | The sha is the **git blob sha of the file content** (verified with `git hash-object` on the downloaded content), **not** the gist commit sha (compared against `GET /gists/{id}/commits`). So a raw URL is content-addressed and immutable. | ✅ real response — spec assumption corrected |
| Raw without sha | `/{owner}/{id}/raw/{filename}` also returns 200 (latest). We only cache sha URLs as immutable. | ✅ real response |
| Raw host headers | `cache-control: max-age=300`, strong `etag`, `access-control-allow-origin: *`, `content-security-policy: default-src 'none'; sandbox`, `content-type: text/plain; charset=utf-8`. No rate-limit headers (does not use REST quota). We still proxy it (CSP `connect-src 'self'`). | ✅ real response |
| Get (`GET /gists/{id}`) | Up to 1 MB content per file; per-file `truncated: true` means fetch `raw_url`. Over 10 MB only `git clone` works. Top-level `truncated: true` means only the first 300 files are listed. Status 200/304/403/404. | ✅ docs |
| Update (`PATCH /gists/{id}`) | Body `description` and/or `files` ("At least one ... is required"). **No `public` field.** `"name": null` deletes; `{ "filename": "new" }` renames; `{ "content": "..." }` edits. "The file will also be deleted if the specified object does not contain at least one of content or filename." Status 200/404/422. | ✅ docs |
| Create (`POST /gists`) | `description`, `public`, `files` (each `content` required). "Don't name your files `gistfile` with a numerical suffix." Status 201/304/403/404/422 (422 also for spam). | ✅ docs |
| Empty content | Docs are silent. Long-standing behavior is a 422 for empty content on create, and an empty-content file in PATCH is dropped. | ❓ assume rejected: empty new files stay local drafts until they have content |
| Commits (`GET /gists/{id}/commits`) | `per_page` (max 100), `page`. Items: `url, version, user, change_status { total, additions, deletions }, committed_at`. | ✅ docs + real response |
| Revision (`GET /gists/{id}/{sha}`) | Returns the **full gist** schema at that revision (not a commit object: no `version`/`committed_at`/`change_status`). Status 200/403/404/422. | ✅ docs |
| Star | `GET` 204 when starred, **404 when not starred** (not an error for us). `PUT` 204 (send `Content-Length: 0`), `DELETE` 204. | ✅ docs |

## API versions

| Topic | Finding | Status |
|---|---|---|
| Supported | `2026-03-10` (end of support not yet scheduled) and `2022-11-28` (supported until **2028-03-10**). Unsupported versions get `410 Gone`. | ✅ docs |
| Default | Requests without `X-GitHub-Api-Version` default to `2022-11-28`. | ✅ docs |
| Changes in `2026-03-10` that touch us | (1) `history` and `forks` removed from the base-gist object on all gist endpoints: we use `/commits` and never read those fields. (2) `rate` removed from `GET /rate_limit`: read `resources.core`. (3) The `beta` media type is deprecated: we send `application/vnd.github+json`. Nothing about pagination, rate-limit headers or error shapes. | ✅ docs |

**Choice:** `GITHUB_API_VERSION=2026-03-10` (D-010). Zod schemas treat `history`/`forks` as absent and read rate limits from `resources.core`, so switching back to `2022-11-28` is safe.

## Rate limits

Source: docs.github.com `rest/using-the-rest-api/rate-limits-for-the-rest-api`, `.../best-practices-for-using-the-rest-api`.

| Topic | Finding | Status |
|---|---|---|
| Primary | 5,000 requests/hour for OAuth user tokens. Unauthenticated: 60/hour. | ✅ docs |
| Headers | `x-ratelimit-limit`, `-remaining`, `-used`, `-reset` (UTC epoch seconds), `-resource`. Present on real responses. | ✅ docs + real response |
| Conditional requests | "does not count against your primary rate limit if a `304` response is returned and the request was made while correctly authorized". Unsafe methods unsupported. | ✅ docs |
| 304 needs identical request headers | A conditional request with the stored ETag but **different** `Accept`/`X-GitHub-Api-Version` headers returned **200**; with identical headers it returned **304**. The proxy must send the same fixed headers on every call. | ✅ real response |
| Unauthenticated 304s | **Do** count (remaining dropped on the 304). Irrelevant to us (all REST calls are authorized), but explains confusing numbers when testing with curl. | ✅ real response |
| Authorized 304 is free | Per docs. | ❓ confirm with a real token in the Phase 0 real-login check |
| Secondary limits | ≤100 concurrent requests; ≤900 points/min for REST (GET = 1, mutations = 5); ≤90 s CPU per 60 s; ≤80 content-creating requests/min and ≤500/hour; OAuth token requests 2,000/hour. Best practice: serial requests, ≥1 s between mutations. "There is not a way to check the status of your secondary rate limit." | ✅ docs |
| Detection | Primary: 403 or 429 with `x-ratelimit-remaining: 0`. Secondary: 403 or 429 with a message that says a secondary rate limit was exceeded (exact text not documented, so match `/secondary rate limit/i` and also treat any `retry-after` as secondary). | ✅ docs |
| Back-off | `retry-after` → wait that many seconds. `remaining == 0` → wait until `reset`. Otherwise ≥60 s then exponential back-off with a retry cap. Ignoring this "may result in the banning of your integration". | ✅ docs |
| `GET /rate_limit` | "does not count against your primary rate limit, but it can count against your secondary rate limit." | ✅ docs |

## Open items for the first real-credential check (end of Phase 0)

1. Token-exchange error shape and status (expect HTTP 200 + `error`).
2. Callback denial params (expect `error=access_denied`).
3. Exact OAuth App setting label for expiring tokens, and whether our app gets `refresh_token` without `offline_access`.
4. Authorized 304 leaves `x-ratelimit-remaining` unchanged.
5. `POST /gists` with empty content returns 422.
6. `GET /gists` response with a token matches the public list schema (no `content`), and `Link` URLs shape for `/gists`.
