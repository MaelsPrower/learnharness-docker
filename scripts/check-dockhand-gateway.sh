#!/usr/bin/env bash
set -euo pipefail

image=${1:?Supply the local LearnHarness image}
project="lh-gateway-$(cat /proc/sys/kernel/random/uuid)"
tmp=$(mktemp -d)
compose=(docker compose --env-file /dev/null -p "$project" -f "$tmp/compose.yaml")
cleanup() {
    "${compose[@]}" down -v >/dev/null 2>&1 || true
    rm -rf "$tmp"
}
trap cleanup EXIT

gateway_image=$(docker compose --env-file /dev/null -f deploy/compose.dockhand.yaml config --format json |
    jq -er '.services.gateway.image')
first_hash=$(docker run --rm "$gateway_image" caddy hash-password --plaintext fixture-first)
second_hash=$(docker run --rm "$gateway_image" caddy hash-password --plaintext fixture-second)
python3 - "$image" "$first_hash" "$second_hash" <<'PY' > "$tmp/compose.yaml"
from pathlib import Path
import sys
image, first, second = sys.argv[1:]
text = Path("deploy/compose.dockhand.yaml").read_text()
text = text.replace("ghcr.io/maelsprower/learnharness-mvp@sha256:REPLACE_WITH_CHECKED_DIGEST", image)
text = text.replace('"80:80"\n      - "443:443"', '"127.0.0.1::443"')
text = text.replace('LH_MANAGED_CONFIG: "true"', 'LH_MANAGED_CONFIG: "false"')
for name, value in [("FIRST", first), ("SECOND", second)]:
    text = text.replace(f"REPLACE_WITH_{name}_BCRYPT_HASH", value.replace("$", "$$"))
    text = text.replace(f"{{$$LH_{name}_SITE}} {{\n", f"{{$$LH_{name}_SITE}} {{\n        tls internal\n")
print(text)
PY
"${compose[@]}" up -d --wait --wait-timeout 120
port=$("${compose[@]}" port gateway 443)
port=${port##*:}
"${compose[@]}" cp gateway:/data/caddy/pki/authorities/local/root.crt "$tmp/root.crt"

check_account() {
    local host=$1 user=$2 own_password=$3 other_user=$4 other_password=$5 path result
    for path in / /api/settings; do
        request=(curl --silent --show-error --noproxy '*' --cacert "$tmp/root.crt" --resolve "$host:$port:127.0.0.1" --max-time 10 --output /dev/null --write-out '%{http_code}')
        result=$("${request[@]}" "https://$host:$port$path")
        test "$result" = 401
        result=$("${request[@]}" --user "$other_user:$other_password" "https://$host:$port$path")
        test "$result" = 401
        result=$("${request[@]}" --user "$user:$own_password" "https://$host:$port$path")
        test "$result" = 200
    done
}

check_account learner-one.example.org learner-one fixture-first learner-two fixture-second
check_account learner-two.example.org learner-two fixture-second learner-one fixture-first
printf '%s\n' 'Both real LearnHarness upstreams enforced gateway authentication over HTTPS.'
