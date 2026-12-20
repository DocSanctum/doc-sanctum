#!/usr/bin/env bash
# Regenerates the backend lockfiles, keeping locked versions that still fit.
# Extra arguments go to uv, for example: --upgrade-package starlette
set -euo pipefail
cd "$(dirname "$0")/../backend"

export UV_CUSTOM_COMPILE_COMMAND="scripts/lock-backend.sh"
compile() {
  uv pip compile --quiet --universal --python-version 3.11 --generate-hashes "$@"
}

compile requirements.txt -o requirements.lock "$@"
# The runtime lock constrains the dev one, so tests run on the shipped versions.
compile requirements-dev.txt -c requirements.lock -o requirements-dev.lock "$@"
