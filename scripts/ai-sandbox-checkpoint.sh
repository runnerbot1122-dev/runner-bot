#!/usr/bin/env bash
# From the linked Codespaces checkout. Creates one disposable isolated VM.
# No tokens, bot files or sessions are transferred. Uses unique checkpoint name.
set -euo pipefail
ref=6903ec7c480338da4a9a3a187841a45ab3301ba3
runner="$(git show "$ref:scripts/ai-test-runner.js" | base64 -w0)"
preflight="$(git show "$ref:scripts/ai-worker-preflight.js" | base64 -w0)"
checkpoint="worker-base-v1-$(date -u +%Y%m%d%H%M%S)"
created="$(railway sandbox create --idle-timeout-minutes 5 --json)"
id="$(printf '%s' "$created" | node -e 'const x=JSON.parse(require("node:fs").readFileSync(0,"utf8")); const id=x.id??x.sandbox?.id;if(typeof id!=="string"||! /^(?:[a-f0-9-]{36}|sbx_[a-zA-Z0-9_-]+)$/.test(id))throw Error("Unknown sandbox ID format; idle timeout will apply");process.stdout.write(id)')"
cleanup(){ railway sandbox destroy --id "$id" || printf '%s\n' 'Explicit cleanup unconfirmed; five-minute idle timeout still applies.' >&2; }
trap cleanup EXIT
railway sandbox exec --id "$id" -- bash -c '
  set -euo pipefail
  work="$(mktemp -d)"
  trap '\''rm -rf -- "$work"'\'' EXIT
  printf "%s" "$1" | base64 -d > "$work/ai-test-runner.js"
  printf "%s" "$2" | base64 -d > "$work/ai-worker-preflight.js"
  docker pull node:20-bookworm-slim
  docker pull python:3.12-slim-bookworm
  AI_DEV_CONTAINER_RUNNER=1 node "$work/ai-worker-preflight.js"
' preflight "$runner" "$preflight"
railway sandbox checkpoint create "$checkpoint" --id "$id"
printf 'CHECKPOINT_READY=%s\n' "$checkpoint"
