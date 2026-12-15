#!/bin/bash

# Redis/pdfgen VM: pause new work, wait for in-flight jobs, then stop the worker containers.
# Deploy the API VM afterwards, then bring the workers back with: docker compose up -d
# From production/: ./api/stop-workers.sh

set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

if [ -f "$SCRIPT_DIR/docker-compose.yml" ]; then
  PRODUCTION_DIR="$SCRIPT_DIR"
elif [ -f "$(dirname "$SCRIPT_DIR")/docker-compose.yml" ]; then
  PRODUCTION_DIR="$(dirname "$SCRIPT_DIR")"
else
  echo "Could not find docker-compose.yml beside this script or in its parent directory." >&2
  exit 1
fi

COMPOSE=(docker compose --project-directory "$PRODUCTION_DIR" -f "$PRODUCTION_DIR/docker-compose.yml")
# netdata is left running so monitoring continues through the deploy.
WORKER_SERVICES=(pdfgen sidekiq texlive texlive-pdfgen jplag gotenberg)

# Pull the new images first so the later docker compose up -d is quick.
"${COMPOSE[@]}" pull "${WORKER_SERVICES[@]}"

"$SCRIPT_DIR/pause-pdfgen.sh"
"$SCRIPT_DIR/wait-for-background-jobs.sh"

echo "Stopping worker containers: ${WORKER_SERVICES[*]}"
"${COMPOSE[@]}" down "${WORKER_SERVICES[@]}"

echo "Workers stopped. Deploy the API VM, then run: docker compose up -d"
