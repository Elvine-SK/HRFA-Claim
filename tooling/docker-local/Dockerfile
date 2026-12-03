# Local Docker run of HRFA-Claim (see README.md here). Build context: the repository root.
# The @elvine-sk packages come from GitHub Packages: the build reads your user .npmrc as a secret (never stored in
# an image layer).
FROM node:24-slim AS deps
WORKDIR /app
RUN corepack enable
COPY . .
RUN --mount=type=secret,id=npmrc,target=/root/.npmrc pnpm install --frozen-lockfile

FROM deps AS web-build
RUN cd apps/web && pnpm run build

# API: the TypeScript sources run with tsx, as in the PM2 setup.
FROM deps AS api
RUN mkdir -p /data/files && chown -R node:node /data/files
WORKDIR /app/apps/api
USER node
EXPOSE 3001
CMD ["node", "--import", "tsx", "src/main.ts"]

# Web: the built Nuxt server (a single-page app; /api is sent to the API by the gateway).
FROM node:24-slim AS web
WORKDIR /app
COPY --from=web-build /app/apps/web/.output ./.output
ENV NODE_ENV=production PORT=3000
USER node
EXPOSE 3000
CMD ["node", ".output/server/index.mjs"]
