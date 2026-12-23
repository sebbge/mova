@echo off
cd /d "%~dp0"

docker info >nul 2>&1 || (
  echo starting docker engine...
  docker desktop start --timeout 180 || exit /b 1
)

docker compose up -d --wait

if /i "%~1"=="reset" (
  echo sources will be synced again...
  docker compose exec -T db psql -q -U mova -d mova_transit -c "DROP SCHEMA IF EXISTS sources CASCADE" || exit /b 1
  docker compose exec -T redis redis-cli flushall
  echo restart the "mova server" window if it was open
)

curl -s -o nul http://localhost:3000/health
if errorlevel 1 (
  start "mova server" cmd /k "cd mova\lib\server && cargo watch -x run"
  echo waiting for server...
) else (
  echo server already running
)

set tries=0
:wait_server
curl -sf -o nul http://localhost:3000/health && goto server_up
set /a tries+=1
if %tries% geq 60 (
  echo server not up after 2 minutes, see the "mova server" window
  exit /b 1
)
timeout /t 2 /nobreak >nul
goto wait_server
:server_up

cd bondi\web
pnpm run dev
