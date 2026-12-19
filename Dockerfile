# The app as one image: the Node server serving the API and the built web app. Not used by the
# live site (Cloudflare, docs/DEPLOY.md); for running it on your own machine or server.

FROM node:26-bookworm-slim AS build
RUN npm install --global pnpm@11.29.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build && find apps/web/dist -name '*.map' -delete
# The API's runtime dependencies only.
RUN pnpm --filter @snipspaces/api deploy --legacy --prod /out

# The runtime dependencies are plain JavaScript, so the small Alpine image is enough.
FROM node:26-alpine
ENV NODE_ENV=production PORT=8787 STATIC_DIR=/app/public
WORKDIR /app
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /out/package.json ./
COPY --from=build /app/apps/api/dist ./dist
COPY --from=build /app/apps/web/dist ./public
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s CMD \
  ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/healthz`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "dist/server.js"]
