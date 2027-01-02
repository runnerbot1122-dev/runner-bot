"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { createHash, randomUUID } = require("node:crypto");
const TTL = 10 * 60 * 1000;
const PERSIST_TTL = 24 * 60 * 60 * 1000;
const LIMIT = 12;
const MAX_TEXT = 2000;
const MAX_RECORDS = 250;
const MAX_BYTES = 32 * 1024 * 1024;

function scopeFor({chat, sender, sessionId, sock} = {}) {
    const account = typeof sessionId === "string" && sessionId.trim() ? sessionId : String(sock?.user?.id || "").replace(/:\d+@/, "@");
    if (![chat, sender, account].every(v => typeof v === "string" && v.length > 0 && v.length <= 256)) throw Error("Invalid conversation identity");
    return { key: createHash("sha256").update(JSON.stringify([account, chat, sender])).digest("hex"),
        privateChat: /@(s\.whatsapp\.net|lid)$/.test(chat) };
}
function compact(messages, now, ttl, limit) {
    return messages.filter(m => m.at <= now && now - m.at < ttl).slice(-limit);
}
function validMessages(messages) {
    return Array.isArray(messages) && messages.length <= LIMIT && messages.length % 2 === 0 &&
        messages.every((m,i) => m && m.role === (i%2 ? "assistant" : "user") && typeof m.content === "string" &&
            m.content.length <= MAX_TEXT && Number.isSafeInteger(m.at) && m.at >= 0 &&
            (i%2===0 || m.at===messages[i-1].at));
}
function createMemoryStore(file = path.join(__dirname, "../sessions/.ai-memory.json"), now = Date.now) {
    function write(data) {
        const bytes = JSON.stringify(data);
        if (Buffer.byteLength(bytes) > MAX_BYTES) throw Error("Memory capacity exceeded");
        fs.mkdirSync(path.dirname(file), {recursive:true,mode:0o700});
        const tmp = file + "." + randomUUID() + ".tmp";
        let fd;
        try {
            fd=fs.openSync(tmp,"wx",0o600);
            fs.writeFileSync(fd,bytes,"utf8"); fs.fsyncSync(fd); fs.closeSync(fd); fd=undefined;
            fs.renameSync(tmp,file);
        } finally {
            if(fd!==undefined)fs.closeSync(fd);
            try{fs.unlinkSync(tmp);}catch(e){if(e.code!=="ENOENT")throw e;}
        }
    }
    function read() {
        let data;
        try {
            if(fs.statSync(file).size>MAX_BYTES)throw Error("Memory capacity exceeded");
            data=JSON.parse(fs.readFileSync(file,"utf8"));
        } catch(e) { if(e.code==="ENOENT")return {}; throw e; }
        if(!data||typeof data!=="object"||Array.isArray(data)||Object.keys(data).length>MAX_RECORDS||
            !Object.entries(data).every(([key,r])=>/^[a-f0-9]{64}$/.test(key)&&r&&typeof r.revision==="string"&&validMessages(r.messages))) throw Error("Invalid memory store");
        let changed=false;
        for(const r of Object.values(data)){
            const messages=compact(r.messages,now(),PERSIST_TTL,LIMIT);
            if(messages.length!==r.messages.length){r.messages=messages;changed=true;}
        }
        if(changed)write(data);
        return data;
    }
    return {
        get(scope){return scope.privateChat ? read()[scope.key] || null : null;},
        enable(scope){
            if(!scope.privateChat)throw Error("Persistent memory requires a private chat");
            const data=read();
            if(data[scope.key])return;
            if(Object.keys(data).length>=MAX_RECORDS)throw Error("Memory capacity exceeded");
            data[scope.key]={revision:randomUUID(),messages:[]};write(data);
        },
        disable(scope){if(!scope.privateChat)return;const data=read();if(data[scope.key]){delete data[scope.key];write(data);}},
        clear(scope){if(!scope.privateChat)return;const data=read();if(data[scope.key]){data[scope.key]={revision:randomUUID(),messages:[]};write(data);}},
        commit(scope,revision,messages){
            if(!scope.privateChat||!revision)return false;
            const data=read(),record=data[scope.key];
            if(!record||record.revision!==revision)return false;
            if(!validMessages(messages))throw Error("Invalid history");
            record.messages=compact(messages,now(),PERSIST_TTL,LIMIT);write(data);return true;
        },
        prune(){read();}
    };
}
function createConversationMemory({store=createMemoryStore(),now=Date.now}={}){
    const ephemeral=new Map(),pending=new Map();
    function sweep(){
        for(const [key,messages] of ephemeral){if(!compact(messages,now(),TTL,6).length)ephemeral.delete(key);}
    }
    function invalidate(scope){ephemeral.delete(scope.key);const task=pending.get(scope.key);if(task)task.cancelled=true;}
    return {
        begin(scope,{allowDegraded=false}={}){
            sweep();
            if(pending.has(scope.key))throw Object.assign(Error("Conversation busy"),{code:"busy"});
            if(pending.size>=100)throw Object.assign(Error("Conversation capacity exceeded"),{code:"busy"});
            let record,degraded=false;
            try{record=store.get(scope);}
            catch(error){
                if(!allowDegraded)throw error;
                // An unreadable store does not establish consent or revision.
                // Never substitute stale RAM history or write a replacement.
                degraded=true;
                ephemeral.delete(scope.key);
            }
            const history=degraded?[]:record ? compact(record.messages,now(),PERSIST_TTL,LIMIT) : compact(ephemeral.get(scope.key)||[],now(),TTL,LIMIT);
            const task={scope,revision:record?.revision,history,cancelled:false,degraded};
            pending.set(scope.key,task);return task;
        },
        complete(task,user,assistant){
            try{
                if(task.cancelled||task.degraded||pending.get(task.scope.key)!==task)return false;
                const at=now(),messages=[...task.history,
                    {role:"user",content:String(user).slice(0,MAX_TEXT),at},
                    {role:"assistant",content:String(assistant).slice(0,MAX_TEXT),at}].slice(-LIMIT);
                if(task.revision)return store.commit(task.scope,task.revision,messages);
                if(ephemeral.size>=1000&&!ephemeral.has(task.scope.key))ephemeral.delete(ephemeral.keys().next().value);
                ephemeral.set(task.scope.key,messages.slice(-LIMIT));return true;
            }finally{if(pending.get(task.scope.key)===task)pending.delete(task.scope.key);}
        },
        abort(task){if(pending.get(task.scope.key)===task)pending.delete(task.scope.key);},
        enable(scope){store.enable(scope);invalidate(scope);},
        disable(scope){store.disable(scope);invalidate(scope);},
        clear(scope){store.clear(scope);invalidate(scope);},
        info(scope){sweep();const record=store.get(scope);return {enabled:!!record,messages:record?.messages.length??(ephemeral.get(scope.key)||[]).length};}
    };
}
const store=createMemoryStore();
const memory=createConversationMemory({store});
module.exports={scopeFor,createMemoryStore,createConversationMemory,store,memory,TTL,PERSIST_TTL,LIMIT};
