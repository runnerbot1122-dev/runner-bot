"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {providerReason,safeReason}=require("../src/utils/aiProviderErrorReason");
const {diagnostic}=require("../src/utils/aiVision");
test("Google ErrorInfo reason is preferred over generic INVALID_ARGUMENT",()=>{
 assert.equal(providerReason({response:{data:{error:{status:"INVALID_ARGUMENT",details:[{reason:"API_KEY_INVALID",metadata:{secret:"do not log"}}]}}}}),"API_KEY_INVALID");
});
test("unknown or sensitive error fields are omitted",()=>{
 assert.equal(providerReason({response:{data:{error:{message:"secret",details:[{reason:"private-value"}]}}}}),null);
 assert.equal(safeReason("private-value"),null);
 assert.deepEqual(diagnostic({code:"invalid_request",status:400,providerReason:"private-value"},"provider"),{phase:"provider",code:"invalid_request",status:400});
});
test("safe provider reason survives multimodal diagnostic",()=>{
 assert.deepEqual(diagnostic({code:"invalid_request",status:400,providerReason:"API_KEY_INVALID"},"provider"),{phase:"provider",code:"invalid_request",status:400,providerReason:"API_KEY_INVALID"});
});
