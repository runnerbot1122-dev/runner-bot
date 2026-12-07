"use strict";
const crypto=require("node:crypto");
const {createWorkspace}=require("./aiWorkspace");
const {applyPatch,createPatch}=require("./aiPatchEngine");
const {inspect,allowed,TARGETS}=require("./aiDeveloperInspector");
const {allowedOwnerChat}=require("./aiOwnerChatAccess");
const groupScopes=new WeakMap();
const hash=s=>crypto.createHash("sha256").update(s,"utf8").digest("hex");
const NEW=/^src\/commands\/(?:member|menu)\/[a-z][a-z0-9_-]{0,39}\.js$/;
async function createFileManager(ctx,{inspectSource=inspect}={}){
    if(!allowedOwnerChat(ctx))throw Error("forbidden");
    const group=ctx.isGroup===true;
    const scope=group?JSON.stringify([ctx.sessionId,ctx.chat,ctx.sender]):null;
    if(group&&(typeof ctx.sessionId!=="string"||!ctx.sessionId||ctx.sessionId.length>128))throw Error("forbidden");
    const workspace=await createWorkspace();
    const entries=new Map();
    let queue=Promise.resolve(),closed=false;
    function serial(fn){const result=queue.then(()=>{if(closed)throw Error("closed_manager");return fn();});queue=result.catch(()=>{});return result;}
    function get(name){const e=entries.get(name);if(!e)throw Error("unknown_file");return e;}
    function describe(name,e){return {name,originalHash:e.originalHash,currentHash:e.currentHash,changed:e.originalHash!==e.currentHash};}
    const manager=Object.freeze({
        importReviewed(target){return serial(async()=>{
            if(group)throw Error("private_source_only");
            if(!Object.hasOwn(TARGETS,target))throw Error("unknown_target");
            const name=TARGETS[target];
            if(entries.has(name))throw Error("already_exists");
            const report=await inspectSource(ctx,target);
            if(report.path!==name||typeof report.source!=="string"||hash(report.source)!==report.sha256)throw Error("invalid_snapshot");
            await workspace.write(name,report.source);
            const e={originalHash:report.sha256,currentHash:report.sha256,originalSource:report.source};entries.set(name,e);return describe(name,e);
        });},
        create(name,source){return serial(async()=>{
            if(typeof name!=="string"||!NEW.test(name)||entries.has(name)||Object.values(TARGETS).includes(name))throw Error("invalid_new_file");
            await workspace.write(name,source);
            const e={originalHash:null,currentHash:hash(source),originalSource:""};entries.set(name,e);return describe(name,e);
        });},
        edit(name,expectedHash,source){return serial(async()=>{
            const e=get(name);
            if(expectedHash!==e.currentHash)throw Error("edit_conflict");
            await workspace.write(name,source);e.currentHash=hash(source);return describe(name,e);
        });},
        applyPatch(name,patch){return serial(async()=>{
            const e=get(name);
            const before=await workspace.read(name);
            if(hash(before)!==e.currentHash)throw Error("workspace_conflict");
            const after=applyPatch(before,patch);
            await workspace.write(name,after);e.currentHash=hash(after);return describe(name,e);
        });},
        diff(name){return serial(async()=>{
            const e=get(name),source=await workspace.read(name);
            if(hash(source)!==e.currentHash)throw Error("workspace_conflict");
            return { ...describe(name,e),patch:createPatch(e.originalSource,source)};
        });},
        read(name){return serial(async()=>({ ...describe(name,get(name)),source:await workspace.read(name)}));},
        list(){return serial(()=>[...entries].map(([name,e])=>describe(name,e)));},
        close(){const result=queue.then(async()=>{closed=true;await workspace.close();entries.clear();});queue=result.catch(()=>{});return result;}
    });
    if(group)groupScopes.set(manager,scope);
    return manager;
}
function ownsGroupWorkspace(manager,ctx){return ctx?.isGroup===true&&allowedOwnerChat(ctx)&&groupScopes.get(manager)===JSON.stringify([ctx.sessionId,ctx.chat,ctx.sender]);}
module.exports={createFileManager,ownsGroupWorkspace};
