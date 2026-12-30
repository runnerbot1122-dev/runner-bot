"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {parseOAuthLine}=require("../scripts/altare-lavalink-oauth-enroll.cjs");
test("accepts the documented verification message only for known HTTPS verification URLs",()=>{
 const prefix="OAUTH INTEGRATION: To give youtube-source access to your account, go to ";
 assert.deepEqual(parseOAuthLine(prefix+"https://www.google.com/device and enter code ABCD-EFGH"),{type:"device",url:"https://www.google.com/device",code:"ABCD-EFGH"});
 assert.deepEqual(parseOAuthLine(prefix+"https://evil.invalid/device and enter code ABCD-EFGH"),{type:"error",code:"UNEXPECTED_VERIFICATION_URL"});
});
test("parses token without exposing it or accepting unrelated log lines",()=>{
 const token="fixture-token-not-a-credential";
 assert.deepEqual(parseOAuthLine("OAUTH INTEGRATION: Token retrieved successfully. Store your refresh token as this can be reused. ("+token+")"),{type:"token",token});
 assert.equal(parseOAuthLine("OAuth access token is "+token),null);
});
test("account denial and expiry stop enrollment",()=>{
 assert.deepEqual(parseOAuthLine("OAUTH INTEGRATION: Account linking was denied. OAuth integration has been canceled."),{type:"error",code:"ACCOUNT_LINK_DENIED"});
 assert.deepEqual(parseOAuthLine("OAUTH INTEGRATION: The device token has expired. OAuth integration has been canceled."),{type:"error",code:"DEVICE_CODE_EXPIRED"});
});

test("startup diagnostics classify errors without copying raw log data",()=>{
 const {startupCategory}=require("../scripts/altare-lavalink-oauth-enroll.cjs");
 assert.equal(startupCategory("java.net.BindException: Address already in use"),"PORT_IN_USE");
 assert.equal(startupCategory("org.springframework.boot.context.config.ConfigDataLocationNotFoundException: private value"),"CONFIGURATION");
 assert.equal(startupCategory("java.lang.OutOfMemoryError: heap space"),"MEMORY_LIMIT");
 assert.equal(startupCategory("Logging system failed to initialize using configuration from secret"),"LOGGING_CONFIG");
 assert.equal(startupCategory("OAuth access token is secret"),null);
 assert.equal(startupCategory("java.lang.NoClassDefFoundError: fixture"),"PLUGIN_CLASS_LOADING");
});

test("refresh event diagnostics do not echo credentials",()=>{
 const {oauthEvent}=require("../scripts/altare-lavalink-oauth-test.cjs");
 assert.equal(oauthEvent("YouTube access token refreshed successfully"),"REFRESH_OK");
 assert.equal(oauthEvent("invalid_grant: sensitive fixture"),"REFRESH_FAILED");
 assert.equal(oauthEvent("OAuth access token is secret"),null);
 assert.equal(oauthEvent("OAUTH INTEGRATION: To give youtube-source access"),"UNEXPECTED_ENROLLMENT");
});
