# Setup

## Prerequisites

- **Node.js 26 LTS** (`.nvmrc`). Node 24+ works. Node runs the API's TypeScript directly in development.
- **pnpm**. Any pnpm 10+ switches itself to the version pinned in `package.json` (`packageManager`). Node 25+ no
  longer bundles corepack, so install pnpm once (`npm i -g pnpm` or the standalone installer from pnpm.io).

## 1. Run without GitHub credentials (mock mode)

Everything works against the in-process mock GitHub, so you can start right away:

```sh
pnpm install
pnpm dev:mock
```

Open http://localhost:5173 and click **Continue with GitHub**. The mock shows its own authorize page; click
**Authorize**. You are signed in as `mock-user` with about 150 generated gists.

Without `SESSION_SECRET` the mock generates a random one, so you are signed out whenever the API restarts (it
restarts on every code change). To stay signed in, create `.env` (step 3) with just a `SESSION_SECRET`.

## 2. Create a development OAuth App (real GitHub)

1. GitHub → **Settings** → **Developer settings** → **OAuth Apps** → **New OAuth App**.
2. Fill in (form as of December 2026):
   - **Application name:** `SnipSpaces (dev)`. (GitHub rejects names that begin with "Gist" or "GitHub".)
   - **Homepage URL:** `http://localhost:5173`
   - **Redirect URIs → Redirect URI:** `http://localhost:5173/api/auth/callback` (exact: `http`, port `5173`,
     no trailing slash). The older form called this field "Authorization callback URL".
   - **Allow wildcard matching:** leave unticked.
   - **Enable Device Flow:** leave unticked.
   - **Expire user access tokens:** keep ticked (default). SnipSpaces refreshes expiring tokens transparently. From
     **2027-01-05** GitHub issues only expiring tokens to newly registered OAuth Apps anyway.
3. **Register application**, copy the **Client ID**, then **Generate a new client secret** and copy it (it is shown
   once).

SnipSpaces requests only the `gist` scope.

## 3. Configure `.env`

```sh
cp .env.example .env
openssl rand -base64 32   # paste the output as SESSION_SECRET
```

Fill in `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` and `SESSION_SECRET`. Leave `MOCK_GITHUB=false`.
`.env` is git-ignored; never commit it. The server validates the file at startup and prints exactly what is wrong.

## 4. Run against real GitHub

```sh
pnpm dev
```

Open http://localhost:5173 and sign in. `GET /api/auth/session` should return your login.

## Production

Production needs a **separate** OAuth App whose callback is `https://<your-domain>/api/auth/callback`, with
`NODE_ENV=production`, `APP_URL=https://<your-domain>` (https is enforced) and a different `SESSION_SECRET`.
`MOCK_GITHUB=true` is refused in production. The live site and your own server: [DEPLOY.md](DEPLOY.md).

## Tests

```sh
pnpm test                                # unit + component (Vitest)
pnpm exec playwright install chromium    # once, before the first e2e run
pnpm e2e                                 # builds, then runs Playwright against the production build + mock
pnpm e2e:cloudflare                      # the same browser tests on the Cloudflare Workers runtime
pnpm check                               # typecheck + lint + test + build (required before committing to main)
pnpm check:licenses                      # license policy (also runs in CI)
```

## Sign-in errors

| `?auth_error=`    | Meaning                                                      | What to do                                                               |
| ----------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------ |
| `access_denied`   | You clicked Cancel on GitHub.                                | Try again.                                                               |
| `state_mismatch`  | The sign-in took over 10 minutes, or started in another tab. | Try again.                                                               |
| `misconfigured`   | GitHub rejected the client credentials or the callback URL.  | Check `GITHUB_CLIENT_ID`/`SECRET` and the callback URL in the OAuth App. |
| `exchange_failed` | GitHub rejected the code.                                    | Try again; if it repeats, check the server log.                          |
| `network`         | The server could not reach GitHub.                           | Check connectivity from the server.                                      |
