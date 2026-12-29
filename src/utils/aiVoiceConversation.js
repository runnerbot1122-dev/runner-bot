"use strict";
// Direct voice conversation is opt-in and restricted to the verified owner.
// Local interpretation may route explicit ordinary voice notes to reviewed local utilities.
// No transcription persistence or model-selected actions.
// Configured local recognition may use the selected text provider.
const {allowedOwnerChat}=require("./aiOwnerChatAccess");
const {normalizeJid,settings,allow,conversationQueue}=require("./aiChatbot");
const {getMode}=require("./aiConversation");
const {collectAudio}=require("./aiAudio");
const {diagnostic}=require("./aiVision");
const {withTyping}=require("./aiTypingPresence");
const recovery=require("./aiResponseRecovery");
const {context:multimodal,serializeHistory}=require("./aiMultimodalContext");
const PROMPT="Responda em português à pergunta ou mensagem falada pelo usuário como em uma conversa normal. Não apenas transcreva. Se não entender a fala, peça esclarecimento. Não execute comandos, ferramentas ou ações externas e não afirme ter realizado ações. Não identifique pessoas pela voz.";
function directVoice(message){
    const m=message?.message;
    if(!m||m.ephemeralMessage||m.viewOnceMessage||m.viewOnceMessageV2||m.viewOnceMessageV2Extension)return null;
    const node=m.audioMessage;
    return node?.ptt===true&&node.viewOnce!==true?node:null;
}
function selectVoice(ctx,config,active,{referenced=false}={}){
    if(!allowedOwnerChat(ctx)||ctx.naturalOwnerVerified!==true||ctx.isCommand||ctx.isInternal||!ctx.message?.key?.id)return null;
    if(ctx.isGroup?ctx.message.key.participant!==ctx.sender:ctx.sender!==ctx.chat)return null;
    if(!normalizeJid(ctx.sender)||[ctx.sock?.user?.id,ctx.sock?.user?.lid,ctx.sock?.user?.jid].map(normalizeJid).includes(normalizeJid(ctx.sender)))return null;
    const node=directVoice(ctx.message);
    if(!node||node.contextInfo?.expiration||node.contextInfo?.ephemeralSettingTimestamp)return null;
    // In tag mode, only an exact scoped reply to an already delivered media
    // analysis is accepted. Bare notes remain ignored, even in active mode.
    if(config?.mode==="tag")return referenced===true?node:null;
    if(!["owner","all"].includes(config?.mode)||!(config.explicit===true||active))return null;
    return node;
}
function createVoiceConversation({getSettings=ctx=>settings.get(ctx),mode=getMode,limiter=allow,download,ask=(prompt,bytes,options)=>require("./aiProviders").askGeminiAudio(prompt,bytes,options),contextStore=multimodal,presence=withTyping,ttsEnabled=()=>process.env.BOT_VOICE_TTS!=="false",synthesize=text=>require("./aiVoiceTts").synthesizeVoice(text),log=info=>console.warn("[IA:voice]",JSON.stringify(info)),localEnabled=()=>process.env.BOT_LOCAL_TRANSCRIPTION==="true",localReplyEnabled=()=>process.env.BOT_LOCAL_VOICE_REPLY==="true",answerLocal=require("./aiLocalVoiceReply").answerLocalVoice,runSpoken=(ctx,text,provider)=>require("./aiFunctionCalling").runSpokenAgent(ctx,text,provider),transcribe=bytes=>require("./aiLocalWhisper").transcribe(bytes),localFallbackEnabled=()=>typeof process.env.RUNNER_LOCAL_WHISPER_DIR==="string"&&require("node:path").isAbsolute(process.env.RUNNER_LOCAL_WHISPER_DIR),sendText=require("./aiTextReplyDelivery").sendText,queue=conversationQueue}={}){
    let active=0;
    return async ctx=>{
        if(!allowedOwnerChat(ctx)||ctx.naturalOwnerVerified!==true||!directVoice(ctx.message))return false;
        function selection(){
            const config=getSettings(ctx),activeMode=mode(ctx);
            let addressedTask=null;
            if(config?.mode==="tag"&&(!localEnabled(ctx)||localReplyEnabled(ctx))&&!ctx.isCommand&&!ctx.isInternal)addressedTask=contextStore.begin(ctx);
            const node=selectVoice(ctx,config,activeMode,{referenced:Boolean(addressedTask?.referenced?.replyId)});
            return {node,activeMode,addressedTask};
        }
        if(!selection().node)return false;
        if(!limiter(ctx,"ai"))return true;
        try{return await queue(ctx,async()=>{
        // Re-evaluate opt-in and exact references after earlier turns finish.
        const {node,activeMode,addressedTask}=selection();
        if(!node)return true;
        const send=text=>ctx.sock.sendMessage(ctx.chat,{text},{quoted:ctx.message});
        if(active>=2){await send("Já existem conversas por voz em andamento. Tente novamente.");return true;}
        active++;
        let phase="download";
        // An uncertain recovery send must not trigger another reply or router.
        const sendRecovery=async text=>{
            if(!text)return;
            phase="delivery";
            try{await sendText(ctx,{text});}
            catch(error){log(diagnostic(error,"delivery"));}
        };
        try{
            const local=localEnabled(ctx);
            const voiceEnabled=!local&&ttsEnabled(ctx);
            const localReply=local&&localReplyEnabled(ctx);
            const task=local&&!localReply?null:addressedTask||contextStore.begin(ctx);
            const deliverInterpreted=async transcript=>{
                phase="provider";
                let result;
                // Local deterministic command interpretation shares the same ledger as text.
                // An uncertain dispatch must never fall through to another responder.
                phase="delivery";
                const operation=await runSpoken(ctx,transcript,activeMode?.provider||"gemini");
                if(operation){
                    if(!operation.toolDelivered)await sendText(ctx,{text:operation.text});
                    return;
                }
                phase="provider";
                try{
                    result=await answerLocal(ctx,transcript,task,activeMode?.provider||"gemini");
                    if(typeof result?.text!=="string"||!result.text.trim())throw Object.assign(Error("empty_response"),{code:"empty_response"});
                }catch(error){
                    log({...diagnostic(error,"provider"),phase:"local_voice_reply"});
                    const text=recovery.recoveryText(error,{style:recovery.recoveryStyle(ctx)});
                    if(text)await sendRecovery("Consegui transcrever seu áudio, mas a IA não conseguiu gerar uma resposta. "+text);
                    return;
                }
                phase="delivery";
                const kind=["code","artifact"].includes(result.kind)?result.kind:"voice";
                const text=kind==="voice"?result.text.trim().slice(0,4000):result.text;
                const delivered=kind==="artifact"?await require("./aiTextArtifact").deliverArtifact(ctx,result):kind==="code"?await require("./aiCodeAnswer").deliverCode(ctx,text,{sendText}):await sendText(ctx,require("./aiReplyPersonalization").personalize(ctx,text));
                if(kind==="artifact")contextStore.complete(task,kind,"Mensagem de voz do usuário (sem transcrição armazenada)",text,delivered,result);
                else contextStore.complete(task,kind,"Mensagem de voz do usuário (sem transcrição armazenada)",text,delivered);
            };
            await presence(ctx,async()=>{
                const bytes=await collectAudio(node,{download});
                if(local){
                    phase="local_transcription";
                    const transcript=await transcribe(bytes);
                    if(typeof transcript!=="string"||!transcript.trim())throw Object.assign(Error("audio_empty"),{code:"audio_empty"});
                    if(!localReply){
                        phase="delivery";
                        await send("🎙️ Transcrição local:\n"+transcript.trim().slice(0,4000));
                        return;
                    }
                    await deliverInterpreted(transcript);
                    return;
                }
                phase="provider";
                const prompt=voiceEnabled?PROMPT+" Prefira respostas faladas concisas, com até 800 caracteres, quando suficiente para responder com precisão.":PROMPT;
                let result;
                try{
                    result=await ask(prompt,bytes,{history:serializeHistory(task?.referenced?[task.referenced]:task?.history)});
                    if(typeof result?.text!=="string"||!result.text.trim())throw Object.assign(Error("empty_response"),{code:"empty_response"});
                }catch(primary){
                    // Local fallback only for a configured installation and
                    // provider unavailability. Interpretation is opt-in;
                    // no raw audio fallback, tools, TTS or transcript persistence.
                    const recoverable=new Set(["model_not_found","not_configured","rate_limit","upstream_error","timeout","empty_response"]);
                    if(!recoverable.has(primary?.code)||!localFallbackEnabled(ctx))throw primary;
                    let transcript;
                    try{
                        log({...diagnostic(primary,"provider"),phase:"voice_provider_fallback"});
                        transcript=await transcribe(bytes);
                        if(typeof transcript!=="string"||!transcript.trim())throw Object.assign(Error("audio_empty"),{code:"audio_empty"});
                    }catch(localError){
                        log({...diagnostic(localError,"provider"),phase:"local_fallback"});
                        throw primary;
                    }
                    if(localReplyEnabled(ctx)){
                        await deliverInterpreted(transcript);
                        return;
                    }
                    phase="delivery";
                    await send("🎙️ Consegui transcrever localmente, mas a IA não conseguiu responder ao áudio agora.\n\n"+transcript.trim().slice(0,4000));
                    return;
                }
                const text=result.text.trim().slice(0,4000);
                if(voiceEnabled&&require("./aiVoiceTts").speechText(text)){
                    let voice;
                    try{voice=await synthesize(text);require("./aiAudio").validateOggOpus(voice);}
                    catch(error){
                        voice=null;
                        const safe=diagnostic(error,"provider");
                        log({...safe,phase:"tts"});
                    }
                    if(voice){
                        phase="delivery";
                        try{
                            const delivered=await ctx.sock.sendMessage(ctx.chat,{audio:voice,mimetype:"audio/ogg; codecs=opus",ptt:true},{quoted:ctx.message});
                            contextStore.complete(task,"voice","Mensagem de voz do usuário (sem transcrição armazenada)",text,delivered);
                            return;
                        }catch(error){
                            // Submission may have succeeded despite an error. Never send a duplicate text reply.
                            log({...diagnostic(error,"delivery"),phase:"tts_delivery"});
                            return;
                        }
                    }
                }
                if(voiceEnabled&&!require("./aiVoiceTts").speechText(text))log({phase:"tts",code:"tts_text",status:null});
                phase="delivery";
                const delivered=await sendText(ctx,require("./aiReplyPersonalization").personalize(ctx,text));
                contextStore.complete(task,"voice","Mensagem de voz do usuário (sem transcrição armazenada)",text,delivered);
            },{type:voiceEnabled?"recording":"composing",maxMs:120000});
        }catch(error){
            log(phase==="local_transcription"?{...diagnostic(error,"provider"),phase:"local_transcription"}:diagnostic(error,phase));
            const errors={audio_limit:"O áudio excede 1 MB ou 60 segundos.",audio_format:"Não consegui ler este formato de áudio.",audio_container:"Não reconheci o formato do arquivo de voz.",audio_decode:"Não consegui decodificar este áudio.",audio_timeout:"O download do áudio demorou demais.",model_not_found:"O modelo Gemini configurado não está disponível.",rate_limit:"O limite temporário da IA foi atingido.",upstream_error:"O Gemini está temporariamente indisponível, mesmo após novas tentativas. Tente novamente mais tarde.",not_configured:"Gemini não está configurado."};
            if(phase!=="delivery"&&error?.code!=="ai_reply_submission_uncertain"){
                const text=Object.hasOwn(errors,error?.code)?errors[error.code]:phase==="local_transcription"?"Não consegui transcrever o áudio localmente. Você pode enviar a pergunta por escrito.":recovery.mediaRecoveryText(error,"audio",{style:recovery.recoveryStyle(ctx)});
                await sendRecovery(text);
            }
        }finally{active--;}
        return true;
        });}catch(error){
            if(error?.code!=="ai_queue_full")throw error;
            try{await sendText(ctx,{text:"O servidor está ocupado neste momento. Não iniciei seu áudio."});}
            catch{log({phase:"delivery",code:"ai_reply_submission_uncertain",status:null});}
            return true;
        }
    };
}
module.exports={directVoice,selectVoice,createVoiceConversation,processVoiceConversation:createVoiceConversation()};
