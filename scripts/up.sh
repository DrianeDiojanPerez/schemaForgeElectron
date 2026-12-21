#!/usr/bin/env bash
set -euo pipefail

here="$(builtin cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

"$here/scripts/backend.sh"

builtin cd "$here"
exec npm start
