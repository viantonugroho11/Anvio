#!/usr/bin/env bash
# Canonical Anvio gateway (re)start with a graceful stop.
#
# Why graceful: a SIGKILL (`pkill -9`) skips the gateway's shutdown handler,
# so in-flight turns never get marked failed and the channel never receives
# the "Task Interrupted" notice. We send SIGTERM first and only escalate to
# SIGKILL if the process refuses to exit. On the next `gateway start` the
# worker's repairInterruptedSessions() still cleans up anything left behind.
#
# Env overrides:
#   ANVIO_HOME           default: ~/.anvio
#   ANVIO_BIN            default: ~/.local/bin/anvio   (the CLI wrapper)
#   ANVIO_GATEWAY_LOG    default: $ANVIO_HOME/workspace/logs/gateway.log
#   ANVIO_HARNESS_DEBUG  default: 1

source ~/.bashrc 2>/dev/null || true

ANVIO_HOME="${ANVIO_HOME:-$HOME/.anvio}"
ANVIO_BIN="${ANVIO_BIN:-$HOME/.local/bin/anvio}"
LOG="${ANVIO_GATEWAY_LOG:-$ANVIO_HOME/workspace/logs/gateway.log}"
mkdir -p "$(dirname "$LOG")"

# SIGTERM, wait up to 15s, then SIGKILL as a last resort.
graceful_stop() {
  local pat="$1"
  pgrep -f "$pat" >/dev/null 2>&1 || return 0
  kill -TERM $(pgrep -f "$pat") 2>/dev/null
  for _ in $(seq 1 15); do
    pgrep -f "$pat" >/dev/null 2>&1 || return 0
    sleep 1
  done
  pgrep -f "$pat" >/dev/null 2>&1 && kill -9 $(pgrep -f "$pat") 2>/dev/null
  return 0
}

graceful_stop "anvio.mjs gateway"
graceful_stop "dist/main.js gateway"
sleep 1

export ANVIO_HARNESS_DEBUG="${ANVIO_HARNESS_DEBUG:-1}"
echo "=== MARKER $(date -u +%H:%M:%S) ===" >> "$LOG"
setsid "$ANVIO_BIN" gateway start >> "$LOG" 2>&1 </dev/null &
disown
echo "anvio gateway (re)started — log: $LOG"
