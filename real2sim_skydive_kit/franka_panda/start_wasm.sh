#!/usr/bin/env bash
# Independent Panda browser simulation; no native renderer or real hardware.
# Set PANDA_PYTHON to choose an interpreter; otherwise python3, then python, whichever runs.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT/.."   # server_wasm.py locates the sibling Piper/ folder from the working directory
PYTHON="${PANDA_PYTHON:-}"
if [[ -z "$PYTHON" ]]; then
  for candidate in python3 python; do
    if "$candidate" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)' >/dev/null 2>&1; then
      PYTHON="$candidate"; break
    fi
  done
fi
[[ -n "$PYTHON" ]] || { echo "No suitable Python 3 interpreter found; set PANDA_PYTHON." >&2; exit 1; }
exec "$PYTHON" -I "$ROOT/server_wasm.py" --host 0.0.0.0 --port 8770
