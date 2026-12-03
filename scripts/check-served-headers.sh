#!/usr/bin/env bash
# Checks the security headers a running HiveXUI container really sends against the ones nginx.conf
# sets: the Content-Security-Policy and the rest, on a page, the runtime files and a built asset,
# and that the Server header names no version. The release workflow runs it on the candidate image
# before publishing. Requests are made inside the container, which publishes no port.
#
# Usage: check-served-headers.sh <container> [nginx.conf]
set -Eeuo pipefail
container=${1:?Usage: check-served-headers.sh <container> [nginx.conf]}
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
config=${2:-$root/nginx.conf}
base=http://127.0.0.1:8080
required=(Content-Security-Policy Cross-Origin-Opener-Policy Permissions-Policy Referrer-Policy X-Content-Type-Options)
fail() { printf 'FAIL: %s\n' "$*" >&2; exit 1; }

# The headers the server block sends on every answer, as "Name: value" lines.
expected=$(sed -n -E \
  -e 's/^[[:space:]]*add_header[[:space:]]+([A-Za-z-]+)[[:space:]]+"([^"]*)"[[:space:]]+always;.*$/\1: \2/p' \
  -e 's/^[[:space:]]*add_header[[:space:]]+([A-Za-z-]+)[[:space:]]+([^"[:space:]]+)[[:space:]]+always;.*$/\1: \2/p' "$config")
for name in "${required[@]}"; do
  grep -q "^$name: " <<< "$expected" || fail "nginx.conf does not set $name on every answer"
done

# wget -S prints the answer's headers, indented, on standard error.
headers_of() {
  docker exec "$container" wget -q -S -O /dev/null "$base$1" 2>&1 | tr -d '\r' | sed -E 's/^[[:space:]]+//'
}

page=$(docker exec "$container" wget -q -O - "$base/")
asset=$(grep -o -E '/assets/[A-Za-z0-9._-]+\.js' <<< "$page" | head -n 1) || true
[[ -n "$asset" ]] || fail 'The page names no built script under /assets/'

for path in /fleet/commands /runtime.json /version.json "$asset"; do
  served=$(headers_of "$path") || fail "$path did not answer"
  grep -q -E '^HTTP/[0-9.]+ 200' <<< "$served" || fail "$path did not answer 200"
  while IFS= read -r line; do
    grep -q -x -F -- "$line" <<< "$served" || fail "$path is served without \"$line\""
  done <<< "$expected"
  if grep -q -i -E '^Server:.*[0-9]' <<< "$served"; then fail "$path names the server version: $(grep -i '^Server:' <<< "$served")"; fi
done
printf 'Security headers match nginx.conf on %s\n' "/fleet/commands /runtime.json /version.json $asset"
