@echo off
rem Runs pnpm inside a Linux dev container (Node + pnpm + Chromium for Playwright).
rem Reason: Windows Smart App Control blocks native bindings of the JS toolchain on the host.
rem Usage:  scripts\pnpm.cmd install | scripts\pnpm.cmd -r test | scripts\pnpm.cmd --filter api dev
rem Mounts THIS working tree; node_modules live in per-worktree labelled volumes (never mixed with the host).
setlocal
for %%I in ("%~dp0..") do set "ROOT=%%~fI"
for /f "delims=" %%K in ('call "%~dp0volume-key.cmd" "%ROOT%"') do set "KEY=%%K"
for /f %%H in ('call "%~dp0image-tag.cmd" "%ROOT%\infra\node-dev\Dockerfile"') do set "IMG=gannar-node:%%H"
if not defined IMG ( echo ERROR: could not compute the Dockerfile hash. & exit /b 1 )
docker image inspect %IMG% >nul 2>&1
if errorlevel 1 (
    echo Building the %IMG% image ^(first time or Dockerfile changed^)...
    docker build -t %IMG% "%ROOT%\infra\node-dev"
    if errorlevel 1 exit /b 1
)
docker volume create --label gannar=1 "gn-nm-%KEY%" >nul
docker volume create --label gannar=1 gn-pnpm-store >nul
if not defined GANNAR_PNPM_TIMEOUT set "GANNAR_PNPM_TIMEOUT=1800"
rem Reach the dev Postgres by service name on its compose network when that network exists (the Windows
rem port forwarding behind host.docker.internal stalls under load, T09a); otherwise keep host.docker.internal.
set "NETARGS="
docker network inspect gannar-dev_default >nul 2>&1
if not errorlevel 1 set "NETARGS=--network gannar-dev_default -e TEST_DATABASE_ADMIN_URL=postgres://gannar:gannar_dev@postgres:5432/postgres"
docker run --rm --init %NETARGS% -v "%ROOT%:/work" -v "gn-nm-%KEY%:/work/node_modules" -v gn-pnpm-store:/pnpm-store ^
  -e npm_config_store_dir=/pnpm-store -e CI=true --add-host host.docker.internal:host-gateway -w /work ^
  %IMG% timeout -s KILL %GANNAR_PNPM_TIMEOUT% pnpm %*
exit /b %errorlevel%
