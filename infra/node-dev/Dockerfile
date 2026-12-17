# Frontend development image: Node, pnpm and Chromium for Playwright.
# It exists because Windows Smart App Control blocks the native bindings of the JS toolchain
# (rolldown, esbuild...) on the host; inside the container that policy does not apply.
#
# Reproducibility: base image pinned by digest, exact tool versions.
# To update: `docker pull node:<version>-bookworm-slim` and copy the digest from
# `docker image inspect node:<version>-bookworm-slim --format '{{index .RepoDigests 0}}'`.
# Keep PLAYWRIGHT_VERSION in sync with @playwright/test in apps/web/package.json.
FROM node:24-bookworm-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f
ARG PNPM_VERSION=10.6.4
ARG PLAYWRIGHT_VERSION=1.65.1
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN npm install -g pnpm@${PNPM_VERSION} playwright@${PLAYWRIGHT_VERSION} \
 && playwright install --with-deps chromium \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /work
