"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {altareBootOptions}=require("../src/core/altareBootOptions");
const base={RUNNER_HOST:"altare",RUNNER_AUTH_STORE:"local",RUNNER_SETTINGS_STORE:"supabase"};
test("Other hosts retain their normal boot behavior",()=>{
 assert.equal(altareBootOptions({RUNNER_HOST:"latamhost",RUNNER_ALTARE_PAIRING:"true"},"local-session"),null);
});
test("Altare pairing is disabled by default, even with a configured number",()=>{
 assert.deepEqual(altareBootOptions({...base,PAIRING_PHONE_NUMBER:"15550100000"},"local-session"),{id:"local-session",pairingNumber:undefined});
});
test("Altare explicit pairing supplies a number without requiring a TTY",()=>{
 assert.deepEqual(altareBootOptions({...base,RUNNER_ALTARE_PAIRING:"true",PAIRING_PHONE_NUMBER:"15550100000"},"local-session"),{id:"local-session",pairingNumber:"15550100000"});
});
test("Altare refuses unsafe storage mode, session id or malformed pairing configuration",()=>{
 assert.throws(()=>altareBootOptions({...base,RUNNER_AUTH_STORE:"supabase"},"local-session"),/ALTARE_STORAGE_MODE_INVALID/);
 assert.throws(()=>altareBootOptions(base,"../outside"),/ALTARE_SESSION_INVALID/);
 assert.throws(()=>altareBootOptions({...base,RUNNER_ALTARE_PAIRING:"yes"},"local-session"),/ALTARE_PAIRING_FLAG_INVALID/);
 assert.throws(()=>altareBootOptions({...base,RUNNER_ALTARE_PAIRING:"true"},"local-session"),/ALTARE_PAIRING_NUMBER_INVALID/);
});
