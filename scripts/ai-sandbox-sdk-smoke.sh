#!/usr/bin/env bash
# One disposable sandbox, fixed draft, no production changes.
set -euo pipefail
umask 077
node -e 'if(Number(process.versions.node.split(".")[0])<22){console.error("Node.js 22+ required");process.exit(1)}'
ref=798c73ca1f6d78336d6aea5de8f7be12f8b775e2
work="$(mktemp -d)"
trap 'unset smoke_token; rm -rf -- "$work"' EXIT
files=(src/utils/aiRailwaySandboxFactory.js src/utils/aiSandboxWorker.js scripts/ai-sandbox-draft.js scripts/ai-console-runner.js scripts/ai-test-runner.js src/utils/aiConsoleResult.js src/utils/aiCommandTest.js)
for f in "${files[@]}"; do
  mkdir -p "$work/$(dirname "$f")"
  git show "$ref:$f" > "$work/$f"
done
cd "$work"
npm init -y >/dev/null
npm install --save-exact --ignore-scripts --no-audit --no-fund railway@3.20.3
cat > smoke.mjs <<'JS'
import { Sandbox } from "railway";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import factory from "./src/utils/aiRailwaySandboxFactory.js";
try {
    const token=process.env.SMOKE_PROJECT_TOKEN;
    delete process.env.SMOKE_PROJECT_TOKEN;
    const worker=factory.createRailwayWorker({
        Sandbox, token, environmentId:"8f23f077-527a-461f-ae1b-6cd37aa13ccd",
        checkpoint:"worker-base-v1"
    });
    const source="return await Promise.resolve(6*7);";
    const hash=createHash("sha256").update(source).digest("hex");
    const result=await worker({language:"javascript_async",source,hash});
    assert.equal(result.hash,hash);
    assert.equal(result.status,"passed");
    assert.equal(result.exitCode,0);
    assert.ok(result.output.split(String.fromCharCode(10)).some(l=>l.trim()==="# 42"));
    console.log("SDK_SMOKE_OK");
} catch(e) {
    // Avoid raw SDK error messages that might contain request credentials.
    const name=typeof e?.name==="string"&&/^[A-Za-z][A-Za-z0-9]{0,80}$/.test(e.name)?e.name:"Error";
    console.error("SDK_SMOKE_FAILED:",name);
    process.exitCode=1;
}
JS
printf '%s' 'Temporary Railway project token (hidden): ' >/dev/tty
IFS= read -rs smoke_token </dev/tty
printf '\n' >/dev/tty
test -n "$smoke_token"
SMOKE_PROJECT_TOKEN="$smoke_token" node smoke.mjs
