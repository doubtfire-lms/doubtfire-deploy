#!/usr/bin/env bash
set -e

cd /workspace/doubtfire-web

port_in_use() {
  fuser -s -n tcp 4200 2>/dev/null
}

wait_for_port() {
  for ((attempt = 0; attempt < 10; attempt++)); do
    if ! port_in_use; then
      return 0
    fi
    sleep 1
  done
  ! port_in_use
}

angular_pids() {
  local pid command
  local pids=($(fuser -n tcp 4200 2>/dev/null))

  if ((${#pids[@]} == 0)); then
    echo 'Port 4200 is in use, but its owner could not be identified.' >&2
    return 1
  fi

  for pid in "${pids[@]}"; do
    command=$(ps -p "$pid" -o args= 2>/dev/null)
    if [[ $(readlink "/proc/$pid/cwd" 2>/dev/null) != "$PWD" ]] \
      || [[ ! "$command" =~ (^|[[:space:]])ng[[:space:]]+serve([[:space:]]|$) ]]; then
      echo "Port 4200 is owned by another process (pid: $pid): $command" >&2
      return 1
    fi
  done

  printf '%s\n' "${pids[@]}"
}

if ! wait_for_port; then
  mapfile -t pids < <(angular_pids)
  if ((${#pids[@]} == 0)); then
    exit 1
  fi

  echo "Stopping the previous Angular server (pid: ${pids[*]})."
  kill -TERM "${pids[@]}"

  if ! wait_for_port; then
    mapfile -t pids < <(angular_pids)
    if ((${#pids[@]} == 0)); then
      exit 1
    fi
    echo "Forcing the previous Angular server to stop (pid: ${pids[*]})."
    kill -KILL "${pids[@]}"
    wait_for_port || { echo 'Port 4200 did not become available.' >&2; exit 1; }
  fi
fi

if npm start; then
  exit 0
else
  start_status=$?
fi

if ((start_status == 130 || start_status == 143)); then
  exit "$start_status"
fi

echo 'Web startup failed. Reinstalling dependencies and retrying once.' >&2
npm ci --force || {
  install_status=$?
  if ((install_status == 130 || install_status == 143)); then
    exit "$install_status"
  fi

  echo "npm ci failed (exit $install_status). Cleaning the npm cache and retrying once." >&2
  npm cache clean --force
  npm ci --force
}

exec npm start
