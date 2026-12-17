# Environment (Windows host)

- Smart App Control blocks freshly built native binaries on this host. **Do not run the JS toolchain (Vite, esbuild, Next build, vitest, playwright) on the host.** Use `scripts\pnpm.cmd <args>`: pnpm inside a Linux container (`infra/node-dev/Dockerfile`, Node 24 + pnpm + Chromium).
- If something is blocked, report it; do not look for workarounds.
- Local infrastructure with `docker compose` (PostgreSQL, the API replicas, a reverse proxy), on ports that do not clash with other projects. Never touch containers or volumes of other projects. Never `wsl --shutdown` while builds run.
- Docker disk: build volumes carry the label `gannar=1`. Keep the cache small; remove the volumes of a worktree when it is deleted.
- Host Node/pnpm may be used only for dependency-free scripts (`scripts/evidence.mjs`).
