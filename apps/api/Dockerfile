# Multi-stage build. Build context is the repository root:
#   docker build -f apps/api/Dockerfile -t gannar-api .
# Base image pinned by digest (same as infra/node-dev/Dockerfile); update both together.
ARG NODE_IMAGE=node:24-bookworm-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f

FROM ${NODE_IMAGE} AS build
RUN npm install -g pnpm@10.6.4
WORKDIR /work
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml .npmrc tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY packages/contracts/package.json packages/contracts/
RUN pnpm install --frozen-lockfile --filter api...
COPY packages/contracts packages/contracts
COPY apps/api apps/api
RUN pnpm --filter contracts build && pnpm --filter api build

# Production dependencies only, installed from the lockfile (reproducible; `pnpm deploy --legacy`
# re-resolved versions without the lockfile).
FROM ${NODE_IMAGE} AS prod-deps
RUN npm install -g pnpm@10.6.4
WORKDIR /work
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml .npmrc ./
COPY apps/api/package.json apps/api/
COPY packages/contracts/package.json packages/contracts/
RUN pnpm install --frozen-lockfile --prod --filter api...

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=prod-deps --chown=node:node /work/node_modules ./node_modules
COPY --from=prod-deps --chown=node:node /work/apps/api/node_modules ./apps/api/node_modules
COPY --from=prod-deps --chown=node:node /work/packages/contracts/node_modules ./packages/contracts/node_modules
COPY --from=build --chown=node:node /work/apps/api/dist ./apps/api/dist
COPY --from=build --chown=node:node /work/packages/contracts/dist ./packages/contracts/dist
COPY --chown=node:node packages/contracts/package.json ./packages/contracts/
COPY --chown=node:node apps/api/package.json ./apps/api/
COPY --chown=node:node apps/api/db/migrations ./apps/api/db/migrations
COPY --chown=node:node contracts/openapi.yaml ./contracts/openapi.yaml
WORKDIR /app/apps/api
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "dist/main.js"]
