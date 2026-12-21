#!/usr/bin/env bash
# Start doc-sanctum via docker compose.
# Auto-rebuilds images when the current commit differs from the last
# commit this script built at (e.g. after `git pull`), or when switching
# between dev/prod mode. Pass --build to force a rebuild regardless.
#
# Prod (default): docker-compose.yml + docker-compose.prod.yml
#   (nginx-served prebuilt frontend, no backend auto-reload) — what real
#   deployments should run.
# Dev (--dev): docker-compose.yml + docker-compose.override.yml
#   (auto-merged by docker compose) — Vite dev server, backend auto-reload.
# Windows (--windows, combinable with --dev): also layers
#   docker-compose.windows.yml, which bind-mounts WINDOWS_VAULT_MOUNT (set in
#   .env — see .env.example) into the backend container read-only, so a local
#   source on the Windows side of the filesystem — not just under the WSL2
#   home directory — is reachable. See docker-compose.windows.yml for details.
# --expose-vectorstore: also publishes the vector store on
#   127.0.0.1:${VECTOR_STORE_HOST_PORT:-8001} for inspection. It is closed by
#   default because Chroma has no authentication.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"

STATE_FILE=".docker_last_build"
MODE_STATE_FILE=".docker_last_mode"
FORCE_BUILD=false
DEV=false
WINDOWS=false
EXPOSE_VECTORSTORE=false

for arg in "$@"; do
  case "$arg" in
    --build)
      FORCE_BUILD=true
      ;;
    --dev)
      DEV=true
      ;;
    --windows)
      WINDOWS=true
      ;;
    --expose-vectorstore)
      EXPOSE_VECTORSTORE=true
      ;;
    *)
      echo "Unknown option: $arg" >&2
      echo "Usage: $0 [--build] [--dev] [--windows] [--expose-vectorstore]" >&2
      exit 1
      ;;
  esac
done

CURRENT_MODE="prod"
COMPOSE_FILES=(docker-compose.yml docker-compose.prod.yml)
if $DEV; then
  CURRENT_MODE="dev"
  COMPOSE_FILES=(docker-compose.yml docker-compose.override.yml)
fi
if $WINDOWS; then
  COMPOSE_FILES+=(docker-compose.windows.yml)
fi
if $EXPOSE_VECTORSTORE; then
  COMPOSE_FILES+=(docker-compose.vectorstore-port.yml)
fi

COMPOSE=(docker compose)
for f in "${COMPOSE_FILES[@]}"; do
  COMPOSE+=(-f "$f")
done

if [ ! -f .env ]; then
  echo ".env file not found. Create one from .env.example first:"
  echo "  cp .env.example .env"
  exit 1
fi

set -a
# shellcheck disable=SC1091
source .env
set +a

# Standalone runs one backend replica, so publish it on a single fixed port.
# Exported rather than unset, because compose would re-read it from .env.
if [ "${DEPLOYMENT_MODE:-standalone}" != "scaleout" ]; then
  export BACKEND_PORT_MAX="${BACKEND_PORT:-8000}"
  export REMOTE_MCP_PORT_MAX="${REMOTE_MCP_PORT:-8020}"
fi

# The container cannot see the host's name, so pass the macOS Bonjour name
# in as the default address for share links unless .env already sets one.
if [ -z "${SHARE_HOST_HINT:-}" ] && command -v scutil >/dev/null 2>&1; then
  LOCAL_HOST_NAME=$(scutil --get LocalHostName 2>/dev/null || true)
  if [ -n "$LOCAL_HOST_NAME" ]; then
    export SHARE_HOST_HINT="${LOCAL_HOST_NAME}.local"
  fi
fi

if $WINDOWS && [ -z "${WINDOWS_VAULT_MOUNT:-}" ]; then
  echo "--windows requires WINDOWS_VAULT_MOUNT to be set in .env — see .env.example." >&2
  exit 1
fi

CURRENT_COMMIT=""
if command -v git >/dev/null 2>&1 && git rev-parse --git-dir >/dev/null 2>&1; then
  CURRENT_COMMIT=$(git rev-parse HEAD)
fi

NEED_BUILD=false
if $FORCE_BUILD; then
  NEED_BUILD=true
elif [ ! -f "$MODE_STATE_FILE" ] || [ "$(cat "$MODE_STATE_FILE")" != "$CURRENT_MODE" ]; then
  # Switching dev <-> prod changes the frontend's build target; without a
  # rebuild, `up` would reuse the previously built image for the old target.
  NEED_BUILD=true
elif [ -n "$CURRENT_COMMIT" ]; then
  if [ ! -f "$STATE_FILE" ] || [ "$(cat "$STATE_FILE")" != "$CURRENT_COMMIT" ]; then
    NEED_BUILD=true
  fi
fi

# docker-compose.yml overlays a writable embedding_model_cache volume at
# $HOME/.cache/chroma on top of the read-only $HOME bind mount. Docker can't
# create that mountpoint on first run if it doesn't already exist on the
# host, because the parent bind is read-only — so ensure it exists first.
mkdir -p "$HOME/.cache/chroma"

if $NEED_BUILD; then
  echo "Changes detected, rebuilding images..."
  # Recreate anonymous volumes too, so dev mode's /app/node_modules picks up
  # the rebuilt image's packages instead of the previous container's copy.
  "${COMPOSE[@]}" up -d --build --renew-anon-volumes
else
  echo "No changes detected, starting with existing images. (force rebuild: $0 --build)"
  "${COMPOSE[@]}" up -d
fi

echo "$CURRENT_MODE" > "$MODE_STATE_FILE"
if [ -n "$CURRENT_COMMIT" ]; then
  echo "$CURRENT_COMMIT" > "$STATE_FILE"
fi

echo ""
echo "doc-sanctum is up ($CURRENT_MODE mode)."
echo "  Frontend: http://localhost:${FRONTEND_PORT:-3000}"
echo "  Backend API: http://localhost:${BACKEND_PORT:-8000}"
echo "  Remote MCP:  port ${REMOTE_MCP_PORT:-8020} on ${REMOTE_MCP_BIND_ADDRESS:-127.0.0.1} (token in Settings)"
echo ""
echo "View logs: docker compose logs -f"
echo "Stop: ./stop.sh"
