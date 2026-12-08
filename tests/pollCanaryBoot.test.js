"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {selectPollCanaryBoot}=require("../src/core/pollCanaryBoot");
const id="existing-bot";
const env={BOT_DEV_POLL_ACCEPTANCE:"true",BOT_DEV_POLL_TEST_SESSION:id,BOT_DEV_POLL_SINGLE_SESSION_ACK:"true"};
function fixture(t){
    const sessionsDir=fs.mkdtempSync(path.join(os.tmpdir(),"poll-boot-"));
    t.after(()=>fs.rmSync(sessionsDir,{recursive:true,force:true}));
    function session(name,creds){
        const dir=path.join(sessionsDir,name);
        fs.mkdirSync(dir,{recursive:true});
        if(creds!==undefined)fs.writeFileSync(path.join(dir,"creds.json"),JSON.stringify(creds));
    }
    return {sessionsDir,session,select:overrides=>selectPollCanaryBoot({env:{...env,...overrides},sessionsDir})};
}
test("disabled canary does not inspect the filesystem",()=>{
    assert.deepEqual(selectPollCanaryBoot({env:{},io:{readdirSync(){throw Error("unexpected");}}}),{mode:"normal"});
});
test("single saved registered session ignores empty default session",t=>{
    const f=fixture(t);f.session(id,{registered:true});f.session("local-session-nova");
    assert.deepEqual(f.select(),{mode:"single",id});
});
test("other session credentials block experimental startup",t=>{
    const f=fixture(t);f.session(id,{registered:true});f.session("other",{registered:false});
    assert.deepEqual(f.select(),{mode:"blocked"});
});
test("absent or unregistered target blocks experimental startup",t=>{
    const f=fixture(t);assert.deepEqual(f.select(),{mode:"blocked"});
    f.session(id,{registered:false});assert.deepEqual(f.select(),{mode:"blocked"});
});
test("invalid ID or missing acknowledgement blocks startup",t=>{
    const f=fixture(t);f.session(id,{registered:true});
    assert.deepEqual(f.select({BOT_DEV_POLL_TEST_SESSION:"../escape"}),{mode:"blocked"});
    assert.deepEqual(f.select({BOT_DEV_POLL_SINGLE_SESSION_ACK:"false"}),{mode:"blocked"});
});
test("malformed credentials and symlink are rejected",t=>{
    const f=fixture(t);f.session(id,{registered:true});
    fs.writeFileSync(path.join(f.sessionsDir,id,"creds.json"),"{");
    assert.deepEqual(f.select(),{mode:"blocked"});
    f.session(id,{registered:true});fs.symlinkSync(path.join(f.sessionsDir,id),path.join(f.sessionsDir,"alias"));
    assert.deepEqual(f.select(),{mode:"blocked"});
});
