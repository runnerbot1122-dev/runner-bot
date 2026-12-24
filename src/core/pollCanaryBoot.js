"use strict";
const fs=require("node:fs");
const path=require("node:path");

// Select exactly one previously registered session before starting any sockets.
// Other saved credentials (including unregistered or malformed ones) block the
// experiment. Empty directories never start another socket during a canary.
function selectPollCanaryBoot({env=process.env,sessionsDir,io=fs}={}){
    if(env.BOT_DEV_POLL_ACCEPTANCE!=="true")return {mode:"normal"};
    const id=env.BOT_DEV_POLL_TEST_SESSION;
    if(typeof id!=="string"||!/^[A-Za-z0-9_-]{1,128}$/.test(id)||
       env.BOT_DEV_POLL_SINGLE_SESSION_ACK!=="true")return {mode:"blocked"};
    try{
        const entries=io.readdirSync(sessionsDir,{withFileTypes:true});
        if(entries.some(entry=>entry.isSymbolicLink()))return {mode:"blocked"};
        const dirs=entries.filter(entry=>entry.isDirectory()).map(entry=>entry.name);
        if(!dirs.includes(id))return {mode:"blocked"};
        for(const other of dirs){
            if(other===id)continue;
            try{
                io.lstatSync(path.join(sessionsDir,other,"creds.json"));
                return {mode:"blocked"};
            }catch(error){if(error.code!=="ENOENT")return {mode:"blocked"};}
        }
        const file=path.join(sessionsDir,id,"creds.json");
        if(!io.lstatSync(file).isFile())return {mode:"blocked"};
        const creds=JSON.parse(io.readFileSync(file,"utf8"));
        if(creds?.registered!==true)return {mode:"blocked"};
        return {mode:"single",id};
    }catch{return {mode:"blocked"};}
}
module.exports={selectPollCanaryBoot};
