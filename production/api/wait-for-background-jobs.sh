#!/bin/bash

# Run after pause-pdfgen.sh. Wait for active PDF generation, then active Sidekiq jobs.
# From production/: ./api/wait-for-background-jobs.sh
# Optional: PDFGEN_DRAIN_TIMEOUT_SECONDS, SIDEKIQ_DRAIN_TIMEOUT_SECONDS,
# and DRAIN_POLL_INTERVAL_SECONDS (all in seconds).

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

COMPOSE=(docker compose --project-directory "$PRODUCTION_DIR" -f "$PRODUCTION_DIR/docker-compose.yml" --profile deploy)
PDFGEN_DRAIN_TIMEOUT_SECONDS="${PDFGEN_DRAIN_TIMEOUT_SECONDS:-1800}"
SIDEKIQ_DRAIN_TIMEOUT_SECONDS="${SIDEKIQ_DRAIN_TIMEOUT_SECONDS:-1800}"
DRAIN_POLL_INTERVAL_SECONDS="${DRAIN_POLL_INTERVAL_SECONDS:-10}"

for value in "$PDFGEN_DRAIN_TIMEOUT_SECONDS" "$SIDEKIQ_DRAIN_TIMEOUT_SECONDS" "$DRAIN_POLL_INTERVAL_SECONDS"; do
  if ! [[ "$value" =~ ^[0-9]+$ ]]; then
    echo "Drain timeouts and polling interval must be whole numbers of seconds." >&2
    exit 1
  fi
done

if [ "$DRAIN_POLL_INTERVAL_SECONDS" -eq 0 ]; then
  echo "DRAIN_POLL_INTERVAL_SECONDS must be greater than zero." >&2
  exit 1
fi

wait_for_pdfgen_to_drain() {
  local start elapsed remaining status
  start=$(date +%s)

  echo "Waiting for active portfolio/PDF generation processes..."
  while true; do
    # Queued portfolios cannot drain while cron is paused. The running task
    # also processes evidence PDFs before it starts any portfolio.
    if remaining=$("${COMPOSE[@]}" exec -T pdfgen pgrep -fc 'rails submission:generate_pdfs'); then
      :
    else
      status=$?
      if [ "$status" -ne 1 ] || [ "$remaining" != "0" ]; then
        echo "Could not check active PDF generation processes." >&2
        return 1
      fi
    fi

    echo "Active portfolio/PDF generation processes remaining: $remaining"
    if [ "$remaining" = "0" ]; then
      return 0
    fi

    elapsed=$(( $(date +%s) - start ))
    if [ "$elapsed" -ge "$PDFGEN_DRAIN_TIMEOUT_SECONDS" ]; then
      echo "Timed out waiting for PDF generation to drain after ${PDFGEN_DRAIN_TIMEOUT_SECONDS}s." >&2
      return 1
    fi

    sleep "$DRAIN_POLL_INTERVAL_SECONDS"
  done
}

wait_for_sidekiq_workers_to_finish() {
  local start elapsed active
  start=$(date +%s)

  echo "PDF generation is idle. Waiting for active Sidekiq jobs..."
  while true; do
    active=$(
      "${COMPOSE[@]}" exec -T pdfgen bundle exec rails runner '
        require "sidekiq/api"
        require "json"

        active = Sidekiq::Workers.new.count do |_process_id, _thread_id, work|
          payload = work["payload"].is_a?(String) ? JSON.parse(work["payload"]) : work["payload"]
          payload.present?
        end

        puts active
      '
    )

    if ! [[ "$active" =~ ^[0-9]+$ ]]; then
      echo "Could not read the active Sidekiq job count: $active" >&2
      return 1
    fi

    echo "Active Sidekiq jobs remaining: $active"
    if [ "$active" = "0" ]; then
      echo "PDF generation and active Sidekiq jobs have drained."
      return 0
    fi

    elapsed=$(( $(date +%s) - start ))
    if [ "$elapsed" -ge "$SIDEKIQ_DRAIN_TIMEOUT_SECONDS" ]; then
      echo "Timed out waiting for active Sidekiq jobs after ${SIDEKIQ_DRAIN_TIMEOUT_SECONDS}s." >&2
      return 1
    fi

    sleep "$DRAIN_POLL_INTERVAL_SECONDS"
  done
}

wait_for_pdfgen_to_drain
wait_for_sidekiq_workers_to_finish
