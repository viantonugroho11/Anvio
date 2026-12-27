#!/usr/bin/env bash
# Install an Anvio release on the server and switch the gateway to it.
#
# Runs as the forced command of the deploy SSH key, so that key can do nothing
# else. The request is "deploy <version> <sha256 of the release tarball>".
# Setup: scripts/deploy/README.md
set -u
# A dropped connection must not stop the script between stopping the old gateway
# and starting the new one.
trap '' HUP PIPE

ANVIO_HOME="${ANVIO_HOME:-$HOME/.anvio}"
LAUNCHER="${ANVIO_LAUNCHER:-$HOME/.local/bin/anvio}"
START="${ANVIO_START:-$HOME/start-gateway.sh}"
URL="${ANVIO_URL:-http://127.0.0.1:3001}"
DOWNLOADS="${ANVIO_DOWNLOADS:-https://github.com/viantonugroho11/Anvio/releases/download}"
IDLE_WAIT="${ANVIO_IDLE_WAIT:-600}"
HEALTH_WAIT="${ANVIO_HEALTH_WAIT:-60}"
KEEP=3
RELEASES="$ANVIO_HOME/releases"
BACKUPS="$ANVIO_HOME/backups"
LOG="$ANVIO_HOME/deploy.log"
GATEWAY='anvio.mjs gateway'

# Workflow logs are public: say() prints short messages only, details go to $LOG.
say() {
  echo "$(date -u +%FT%TZ) $*" >>"$LOG"
  echo "$*" 2>/dev/null || true
}
die() {
  say "ERROR: $*"
  exit 1
}

read -r action version sha256 extra <<<"${SSH_ORIGINAL_COMMAND:-$*}"
unset SSH_ORIGINAL_COMMAND
[ "$action" = deploy ] && [ -z "$extra" ] || die 'expected: deploy <version> <sha256>'
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die 'invalid version'
[[ "$sha256" =~ ^[0-9a-f]{64}$ ]] || die 'invalid sha256'

for tool in curl flock pgrep pkill sha256sum setsid; do
  command -v "$tool" >/dev/null || die "missing on the server: $tool"
done

exec 9>"$ANVIO_HOME/deploy.lock"
flock -w 900 9 || die 'another deploy is still running'

current=$(sed -n 's#^R=.*/releases/\([^"/]*\)"$#\1#p' "$LAUNCHER")
[ -n "$current" ] && [ -d "$RELEASES/$current" ] || die 'cannot read the current release from the launcher'
if [ "$current" = "$version" ]; then
  say "$version is already installed"
  exit 0
fi
newest=$(printf '%s\n%s\n' "$current" "$version" | sort -V | tail -1)
[ "$newest" = "$version" ] || die "$version is older than the current $current"

# --- install beside the running release ---
target="$RELEASES/$version"
if [ -e "$target" ]; then
  [ -e "$target/.auto-deploy" ] || die "$version exists and was not installed by this script"
  rm -rf -- "$target"
fi
say "installing $version (current: $current)"
install_release() {
  mkdir -p "$target/app" && touch "$target/.auto-deploy" || return 1
  cp -a "$RELEASES/$current/node" "$target/node" || return 1
  curl -fsSL --retry 5 --retry-all-errors -o "$target/anvio.tgz" \
    "$DOWNLOADS/v$version/anvio-$version.tgz" || return 1
  echo "$sha256  $target/anvio.tgz" | sha256sum -c - || return 1
  cd "$target/app" || return 1
  echo '{"name":"app","private":true}' >package.json
  PATH="$target/node/bin:$PATH" npm install --no-fund --no-audit "$target/anvio.tgz" || return 1
  [ "$("$target/node/bin/node" node_modules/@viantech/anvio/bin/anvio.mjs --version)" = "$version" ] || return 1
  "$target/node/bin/node" -e 'new (require("better-sqlite3"))(":memory:").prepare("select 1").get()'
}
if ! (install_release) >>"$LOG" 2>&1 9>&-; then
  rm -rf -- "$target"
  die 'install failed; the running gateway was not touched (details: deploy.log on the server)'
fi

# --- switch ---
healthy() {
  for _ in $(seq "$HEALTH_WAIT"); do
    curl -sf -m 2 "$URL/health" >/dev/null && pgrep -f "releases/$1/.*$GATEWAY" >/dev/null && return 0
    sleep 1
  done
  return 1
}
start_gateway() { "$START" >>"$LOG" 2>&1 9>&-; }

say 'waiting until no chat is being answered'
deadline=$((SECONDS + IDLE_WAIT))
until ready=$(curl -s -m 5 "$URL/readyz"); [[ "$ready" == *'"pendingRuns":0'* ]]; do
  # A gateway that is down has no runs to wait for.
  pgrep -f "$GATEWAY" >/dev/null || break
  [ "$SECONDS" -lt "$deadline" ] || die 'the gateway stayed busy; nothing was switched'
  sleep 2
done

pkill -TERM -f "$GATEWAY"
for _ in $(seq 20); do
  pgrep -f "$GATEWAY" >/dev/null || break
  sleep 1
done
if pgrep -f "$GATEWAY" >/dev/null; then
  start_gateway
  die 'the gateway did not stop in time; restarted the current release'
fi

backup="$BACKUPS/$(date +%Y%m%d-%H%M%S)-auto"
if ! (umask 077 && mkdir -p "$backup" && cp -a "$ANVIO_HOME/workspace" "$backup/workspace" &&
  cp -a "$LAUNCHER" "$backup/anvio-launcher") >>"$LOG" 2>&1; then
  start_gateway
  die 'backup failed; restarted the current release'
fi

sed -i "s#/releases/$current\"#/releases/$version\"#" "$LAUNCHER"
start_gateway
if ! healthy "$version"; then
  say "$version is not healthy, going back to $current"
  cp -a "$backup/anvio-launcher" "$LAUNCHER"
  start_gateway
  healthy "$current" && die "rolled back to $current, which is healthy"
  die "rolled back to $current, but it is NOT healthy either"
fi
say "$version is running and healthy"

# --- clean up, only what this script made ---
# shellcheck disable=SC2012 # names are versions and timestamps
cd "$RELEASES" && for dir in $(ls -1 | sort -rV); do
  [ -e "$dir/.auto-deploy" ] && [ "$dir" != "$version" ] && [ "$dir" != "$current" ] && echo "$dir"
done | tail -n +$((KEEP - 1)) | xargs -r rm -rf --
# shellcheck disable=SC2012
cd "$BACKUPS" && ls -1d -- *-auto | sort -r | tail -n +$((KEEP + 1)) | xargs -r rm -rf --
exit 0
