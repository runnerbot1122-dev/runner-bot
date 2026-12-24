#!/usr/bin/env bash
# Restore only the named, reviewed checkpoint. No bot credentials are copied.
set -euo pipefail
ref=92be3a2e2d20782526b162d3582df9553070a00f
files=(scripts/ai-sandbox-draft.js scripts/ai-console-runner.js scripts/ai-test-runner.js src/utils/aiConsoleResult.js src/utils/aiCommandTest.js)
payloads=()
for f in "${files[@]}"; do
  payloads+=("$(git show "$ref:$f" | base64 -w0)")
done
created="$(railway sandbox create --checkpoint worker-base-v1 --idle-timeout-minutes 5 --json)"
id="$(printf '%s' "$created" | node -e 'const x=JSON.parse(require("node:fs").readFileSync(0,"utf8"));const id=x.id??x.sandbox?.id;if(typeof id!=="string"||! /^(?:[a-f0-9-]{36}|sbx_[a-zA-Z0-9_-]+)$/.test(id))throw Error("Unknown sandbox ID; idle timeout applies");process.stdout.write(id)')"
cleanup(){ railway sandbox destroy --id "$id" || printf '%s\n' 'Cleanup unconfirmed; five-minute idle timeout applies.' >&2; }
trap cleanup EXIT
railway sandbox exec --id "$id" -- bash -c '
  set -euo pipefail
  docker image inspect node:20-bookworm-slim python:3.12-slim-bookworm >/dev/null
  echo "RESTORED_IMAGES_OK"
  umask 077
  mkdir -p /tmp/ai-worker/scripts /tmp/ai-worker/src/utils
  files=(scripts/ai-sandbox-draft.js scripts/ai-console-runner.js scripts/ai-test-runner.js src/utils/aiConsoleResult.js src/utils/aiCommandTest.js)
  for f in "${files[@]}"; do
    printf "%s" "$1" | base64 -d > "/tmp/ai-worker/$f"
    shift
  done
  cd /tmp/ai-worker
  for lang in javascript javascript_async python; do
    node -e '\''const fs=require("node:fs"),crypto=require("node:crypto"),language=process.argv[1];const source=language==="python"?"print(6*7)":language==="javascript_async"?"return await Promise.resolve(6*7);":"console.log(6*7)";fs.writeFileSync("request.json",JSON.stringify({language,source,hash:crypto.createHash("sha256").update(source).digest("hex")}));'\'' "$lang"
    result="$(AI_DEV_CONTAINER_RUNNER=1 node scripts/ai-sandbox-draft.js)"
    printf "%s" "$result" | node -e '\''const assert=require("node:assert/strict"),fs=require("node:fs"),r=JSON.parse(fs.readFileSync(0,"utf8")),d=JSON.parse(fs.readFileSync("request.json","utf8"));assert.equal(r.hash,d.hash);assert.equal(r.result.status,"passed");assert.equal(r.result.exitCode,0);assert.ok(r.result.output.split(String.fromCharCode(10)).some(line=>line.trim()===(d.language==="python"?"42":"# 42")),"expected exact output line");console.log("PASS: "+d.language);'\''
  done
  echo "RESTORE_SMOKE_OK"
' smoke "${payloads[@]}"
