# Deploying SnipSpaces

The live site runs on **Cloudflare Workers** (free plan) at
https://snipspaces.dev. The same app also runs as a Docker image on your own server
(see "Your own server").

## Cloudflare (the live site)

One Worker serves the website (`apps/web`) and the API (`apps/api`); `wrangler.jsonc` configures it. Cloudflare
builds and deploys every push to `main`.

### First deploy

1. **Push** the code to GitHub.
2. In the Cloudflare dashboard: **Workers & Pages** > **Create application** > **GitHub**. When GitHub asks,
   choose **Only select repositories** and pick this one.
3. Settings:
   - Project name: `snipspaces` (it must match `name` in `wrangler.jsonc`)
   - Build command: `pnpm check`
   - Deploy command: `npx wrangler deploy` (the default)
   - Root directory: leave empty
4. **Save and Deploy.** The build takes a few minutes.
5. Add the secrets: **Workers & Pages** > `snipspaces` > **Settings** > **Variables and Secrets** > **Add**,
   type **Secret**, for each of:

   | Name                   | Value                                                                           |
   | ---------------------- | ------------------------------------------------------------------------------- |
   | `GITHUB_CLIENT_ID`     | From the production GitHub OAuth App                                            |
   | `GITHUB_CLIENT_SECRET` | From the same app (shown once; generate a new one if lost)                      |
   | `SESSION_SECRET`       | `openssl rand -base64 32`, different from the one on your machine               |
   | `RESEND_API_KEY`       | Contact form: an API key from resend.com, signed up with `CONTACT_TO`'s address |

   Then select **Deploy**. Until the secrets exist, the site loads but says the server is not set up.

The OAuth App's redirect URI must be exactly
`https://snipspaces.dev/api/auth/callback`.

**If the first build fails while setting up Node:** the project asks for Node 26 (`.nvmrc`). Change that
file to `24`, commit and push; the build and tests were verified on 24 too.

### Check it

1. Open the site and sign in.
2. Change a throwaway gist, save it, and confirm on gist.github.com.
3. Save one large file (about 2 MB). The free plan allows 10 ms of processing per request; if a large save
   fails with an error, see "Limits".
4. Sign out.

### Later changes

Push to `main`. Cloudflare runs `pnpm check` first: if it fails, the old version stays live. Browser tests run
in GitHub Actions, not in Cloudflare, so also look at the Actions tab.

**Rollback:** `snipspaces` > **Deployments** > pick the earlier version > **Rollback**.

**Logs:** `snipspaces` > **Logs**. Cloudflare's own request log is off on purpose: it would record sign-in
codes and file links (D-061). Do not turn it on.

### The domain

`snipspaces.dev` is registered at Name.com (until 23 December 2027) and uses Cloudflare's nameservers. It is a
**Custom Domain** of the Worker (**Settings** > **Domains & Routes**), set in the dashboard and not in
`wrangler.jsonc`. The old address, `snipspaces.shubhashish.workers.dev`, forwards its pages there (D-077).

To move to another domain:

1. Ask people to save unsaved work to GitHub first: drafts and settings are kept per address.
2. Add the domain to Cloudflare (**Domains** > **Add domain** > **Connect an existing domain**), change the
   nameservers where it was bought, and wait for **Active**.
3. `snipspaces` > **Settings** > **Domains & Routes** > **Add** > **Custom Domain**.
4. In the GitHub OAuth App: **add** the new redirect URI and keep the old one until step 5 is live.
5. In the code: `APP_URL` in `wrangler.jsonc`, and the `og:url` / `og:image` addresses in
   `apps/web/index.html`. Push.

### Limits (free plan)

- 100,000 requests a day; after that requests fail until 00:00 UTC. No charge.
- 10 ms of CPU per request (waiting for GitHub does not count). Very large saves may exceed it. If that
  happens, the choices are the paid plan or running the Docker image instead.
- The sign-in rate limit is kept per running copy of the Worker, so it is weaker than on one server.

### Try the Cloudflare build on your machine

`pnpm e2e:cloudflare` runs the browser tests against it, with the fake GitHub.

## Your own server (Docker)

For one Ubuntu server with a domain pointing at it (DNS `A` record) and ports 80 and 443 open.

1. Install Docker Engine with the Compose plugin: https://docs.docker.com/engine/install/ubuntu/
2. Get the code: `git clone <your repository> snipspaces && cd snipspaces`
3. Create a GitHub OAuth App with redirect URI `https://YOUR.DOMAIN/api/auth/callback`.
4. `cp .env.example .env`, then set:

   ```sh
   GITHUB_CLIENT_ID=...
   GITHUB_CLIENT_SECRET=...
   SESSION_SECRET=...            # openssl rand -base64 32
   DOCKER_NODE_ENV=production
   DOCKER_APP_URL=https://YOUR.DOMAIN
   DOCKER_TRUST_PROXY=true
   ```

5. `cp Caddyfile.example Caddyfile` and put your domain in it.
6. `docker compose --profile https up -d --build`

Caddy gets the HTTPS certificate by itself. Update with `git pull`, then the command in step 6. Logs:
`docker compose logs -f app`.

## Docker on your own machine

With `.env` set up as in `docs/SETUP.md`, stop `pnpm dev`, then:

```sh
docker compose up --build                     # http://localhost:5173
MOCK_GITHUB=true docker compose up --build    # with the fake GitHub
```
