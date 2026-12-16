#!/usr/bin/env bash
set -e

sleep 1

cd /workspace/doubtfire-api

pid_file=tmp/pids/server.pid
if [[ -f "$pid_file" ]]; then
  pid=$(<"$pid_file")
  if [[ "$pid" =~ ^[0-9]+$ ]] && kill -0 "$pid" 2>/dev/null \
    && [[ $(readlink "/proc/$pid/cwd" 2>/dev/null) == "$PWD" ]] \
    && [[ $(ps -p "$pid" -o args= 2>/dev/null) =~ (puma|rails[[:space:]]+(s|server)([[:space:]]|$)) ]]; then
    echo "Rails server is already running (pid: $pid)."
    exit 0
  fi

  echo "Removing stale Rails PID file ($pid_file)."
  rm -f -- "$pid_file"
fi

bundle check || bundle install
exec rails s -b 0.0.0.0
