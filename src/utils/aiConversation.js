const { askWithFallback } = require("./aiProviders");
const replyNYX = require("./replyNYX");
const { store, buildSystemPrompt } = require("./aiPersonality");
const { getBotName } = require("./botNameStore");
const { scopeFor, memory, TTL } = require("./aiMemory");

const {withTyping}=require("./aiTypingPresence");
const modes = new Map();
function getMode(ctx) {
    const {key}=scopeFor(ctx), value=modes.get(key);
    if(!value||value.expiresAt<=Date.now()){modes.delete(key);return null;}
    return value;
}
function setMode(ctx, provider="gemini") {
    const {key}=scopeFor(ctx);
    for(const [k,value] of modes)if(value.expiresAt<=Date.now())modes.delete(k);
    if(modes.size>=1000&&!modes.has(key))throw Error("Mode capacity exceeded");
    const value={provider,enabledAt:Date.now(),expiresAt:Date.now()+TTL};
    modes.set(key,value);return value;
}
function clearMode(ctx){modes.delete(scopeFor(ctx).key);clearHistory(ctx);}
function clearInteractiveHistory(ctx){require("./aiMultimodalContext").context.clear(ctx);require("./aiRichMenu").richMenu.clear(ctx);require("./aiPortableAgent").taskLedger.clear(ctx);require("./aiPlanPreview").previewStore.clear(ctx);require("./aiClarification").clarificationStore.clear(ctx);}
function clearHistory(ctx){memory.clear(scopeFor(ctx));clearInteractiveHistory(ctx);}
function getHistoryInfo(ctx){return memory.info(scopeFor(ctx));}
function setPersistentMemory(ctx, enabled){
    const scope=scopeFor(ctx);
    if(!scope.privateChat)throw Error("Private chat required");
    if(enabled)memory.enable(scope);else memory.disable(scope);
    clearInteractiveHistory(ctx);
}
async function askConversation({chat,sender,sessionId,sock,provider,text,fallback=[],agentContext=null,deliverResult=null,freshTopic=false}){
    const scope=scopeFor({chat,sender,sessionId,sock});
    const task=memory.begin(scope,{allowDegraded:true});
    if(task.degraded)console.warn("[IA:memory] history_unavailable");
    try{
        let style;
        try{style=store.get(chat,sender);}
        catch{style="natural";console.warn("[IA:personality] settings_unavailable");}
        let runtimeContext="";
        if(agentContext?.naturalOwnerVerified===true&&require("./aiOwnerChatAccess").allowedOwnerChat(agentContext)){
            try{
                const catalog=require("./aiCommandRegistry").getRegistry().catalog(agentContext);
                runtimeContext="\nCapacidades nativas disponíveis neste chat: "+JSON.stringify(catalog.map(t=>({name:t.name,command:t.command,description:t.description})))+". Você está em "+(agentContext.isGroup?"um grupo":"uma conversa privada")+" e o interlocutor atual foi verificado como dono. Não afirme execução pelo simples fato de uma ferramenta estar disponível; somente o executor confirma resultados.";
            }catch{}
        }
        const messages=[
            {role:"system",content:buildSystemPrompt(style,getBotName())+runtimeContext+(agentContext?"\n"+require("./aiVerifiedMentions").ownMentionContext(agentContext,getBotName()):"")+(task.degraded?"\nO histórico está temporariamente indisponível. Responda apenas com o contexto atual. Se faltar uma referência anterior, informe isso e peça o contexto necessário; não invente lembranças.":"")},
            ...(freshTopic?[]:task.history.map(({role,content})=>({role,content}))),
            {role:"user",content:text}
        ];
        const respond=async()=>{
            try{return {...await askWithFallback(provider,messages,fallback),contextSafe:true};}
            catch(error){
                const recovery=require("./aiResponseRecovery");
                const local=recovery.socialRecovery(error,text,style,getBotName());
                if(!local)throw error;
                return {text:local,provider:"local",diagnostic:true};
            }
        };
        const result=agentContext ? await require("./aiFunctionCalling").runAgent({ctx:{...agentContext,text},messages,provider,fallback:respond}) : await respond();
        // Natural/continuous routing can hold the memory transaction until submission.
        // A failed or partial send must not become an assistant turn in history.
        if(typeof deliverResult==="function"&&await deliverResult(result)!==true)return result;
        // Keep raw administrative metrics out of provider-bound conversation history.
        try{memory.complete(task,text,result.diagnostic?"Consulta local respondida; resultados operacionais não armazenados no histórico.":result.text);}
        catch{console.warn("[IA:memory] history_write_failed");}
        // A storage failure must not replace a generated answer or repeat a tool.
        return result;
    } finally {memory.abort(task);}
}
async function processContinuousMessage(ctx) {
    const {sock,message,chat,sender,text}=ctx;
    const active=getMode(ctx);
    if(!active||!String(text||"").trim())return false;
    return withTyping(ctx,async()=>{
    const recovery=require("./aiResponseRecovery");
    let messageText;
    try{
        await askConversation({...ctx,provider:active.provider,text:String(text).trim(),fallback:["openrouter","nvidia"],deliverResult:async result=>{
            if(typeof result.text!=="string"||!result.text.trim())return false;
            try{
                await replyNYX({sock,chat,message,sender},result.text,"bot");
                return true;
            }catch(error){
                console.error("[IA:modoia:delivery]",JSON.stringify({code:recovery.safeCode(error)}));
                return false;
            }
        }});
    }catch(error){
        console.error("[IA:modoia]",JSON.stringify({codes:recovery.failureCodes(error)}));
        messageText=recovery.recoveryText(error,{question:text,style:recovery.recoveryStyle(ctx)});
    }
    // Generation and delivery have separate failure boundaries. A delivery
    // failure can be ambiguous; do not send an additional message or re-route.
    if(messageText){
        try{await replyNYX({sock,chat,message,sender},messageText,"bot");}
        catch(error){console.error("[IA:modoia:delivery]",JSON.stringify({code:recovery.safeCode(error)}));}
    }
    return true;
    });
}
module.exports={askConversation,getMode,setMode,clearMode,clearHistory,getHistoryInfo,setPersistentMemory,processContinuousMessage,TTL};
