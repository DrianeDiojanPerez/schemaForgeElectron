#!/usr/bin/env bash
set -euo pipefail

here="$(builtin cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
backend="${SCHEMAFORGE_BACKEND_DIR:-$here/../schemaForgeBackend}"

if [ ! -f "$backend/docker-compose.yaml" ]; then
	echo "No backend at $backend. Set SCHEMAFORGE_BACKEND_DIR to its folder." >&2
	exit 1
fi

since="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
was_up="$(docker ps -q --filter name=schemaforge-api-dev --filter status=running)"

docker network inspect schemaforge-bridge >/dev/null 2>&1 || docker network create schemaforge-bridge >/dev/null
docker compose --project-directory "$backend" --profile dev up -d

# The published port answers before the API does, so wait for the API's
# own log line. A container that was already up will not print it again.
if [ -z "$was_up" ]; then
	echo "Waiting for the backend..."
	for _ in $(seq 1 150); do
		if docker logs --since "$since" schemaforge-api-dev 2>&1 | grep -q "server listening"; then
			break
		fi
		sleep 2
	done
fi

echo "Backend is up."
