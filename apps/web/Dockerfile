# Next.js standalone image. Build context is the repository root:
#   docker build -f apps/web/Dockerfile -t gannar-web .
# Base image pinned by digest (same as apps/api/Dockerfile); update both together.
# Workspace packages (contracts, i18n, ui, simulator) are TypeScript sources transpiled by Next
# (transpilePackages), so the standalone trace carries what the web app and the simulator control need.
ARG NODE_IMAGE=node:24-bookworm-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f

FROM ${NODE_IMAGE} AS build
RUN npm install -g pnpm@10.6.4
WORKDIR /work
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml .npmrc tsconfig.base.json ./
COPY apps/web/package.json apps/web/
COPY apps/simulator/package.json apps/simulator/
COPY packages/contracts/package.json packages/contracts/
COPY packages/i18n/package.json packages/i18n/
COPY packages/ui/package.json packages/ui/
RUN pnpm install --frozen-lockfile --filter web...
COPY packages packages
COPY apps/simulator apps/simulator
COPY design/gannar design/gannar
COPY apps/web apps/web
ENV NEXT_TELEMETRY_DISABLED=1
# contracts exports its compiled dist at runtime (D104); Next resolves the default condition, so build it first.
RUN pnpm --filter contracts build
RUN pnpm --filter web build

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /work/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /work/apps/web/.next/static ./apps/web/.next/static
RUN mkdir -p apps/web/public
WORKDIR /app/apps/web
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/').then(r=>process.exit(r.status<500?0:1),()=>process.exit(1))"]
CMD ["node", "server.js"]
