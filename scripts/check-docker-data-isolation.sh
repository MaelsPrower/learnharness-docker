#!/usr/bin/env bash
set -euo pipefail

image=${1:?Supply the local LearnHarness image}
image_id=$(docker image inspect --format '{{.Id}}' "$image")
run_id=$(cat /proc/sys/kernel/random/uuid)
first="lh-isolation-${run_id}-first"
second="lh-isolation-${run_id}-second"
trap 'docker volume rm "$first" "$second" >/dev/null 2>&1 || true' EXIT

docker volume create "$first" >/dev/null
docker volume create "$second" >/dev/null

probe() {
    docker run --rm --network none --mount "type=volume,source=$1,target=/data" \
        --entrypoint node "$image_id" -e '
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const [expected, next] = process.argv.slice(1);
for (const file of [
    path.join(process.env.LH_DATA_DIR, ".isolation-probe"),
    process.env.LH_AUTH_FILE + ".isolation-probe",
]) {
    if (expected === "empty") assert.equal(fs.existsSync(file), false, file);
    else assert.equal(fs.readFileSync(file, "utf8"), expected, file);
    if (next) fs.writeFileSync(file, next, { flag: "wx" });
}
' "${@:2}"
}

probe "$first" empty first
probe "$second" empty second
probe "$first" first
probe "$second" second
printf '%s\n' 'Both instances retained their own markers across restarts.'
