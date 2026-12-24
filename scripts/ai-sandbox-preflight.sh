#!/usr/bin/env bash
# Run from a trusted Codespaces checkout, targeting the existing disposable sandbox.
# Transfers only two reviewed source files, never the checkout, environment or credentials.
set -euo pipefail
ref=6903ec7c480338da4a9a3a187841a45ab3301ba3
runner="$(git show "$ref:scripts/ai-test-runner.js" | base64 -w0)"
preflight="$(git show "$ref:scripts/ai-worker-preflight.js" | base64 -w0)"
railway sandbox exec -- bash -c '
  set -euo pipefail
  work="$(mktemp -d)"
  trap '\''rm -rf -- "$work"'\'' EXIT
  printf "%s" "$1" | base64 -d > "$work/ai-test-runner.js"
  printf "%s" "$2" | base64 -d > "$work/ai-worker-preflight.js"
  node --check "$work/ai-test-runner.js"
  node --check "$work/ai-worker-preflight.js"
  docker pull node:20-bookworm-slim
  docker pull python:3.12-slim-bookworm
  AI_DEV_CONTAINER_RUNNER=1 node "$work/ai-worker-preflight.js"
' preflight "$runner" "$preflight"
