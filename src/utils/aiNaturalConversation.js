"use strict";
const { settings,allow,createRouter }=require("./aiChatbot");
const { getMode,askConversation }=require("./aiConversation");
const { getBotName }=require("./botNameStore");
const {withTyping}=require("./aiTypingPresence");
const {personalize}=require("./aiReplyPersonalization");
const {sendText}=require("./aiTextReplyDelivery");
const {context:multimodal,isFollowup,answerFollowup,mediaHistory,missingMediaReference,explicitContext}=require("./aiMultimodalContext");
const {createNaturalDeveloper}=require("./aiNaturalDeveloper");
const naturalDeveloper=createNaturalDeveloper({enabled:()=>process.env.BOT_DEV_CONSOLE==="true"&&process.env.BOT_DEV_CODE_AGENT==="true"&&process.env.BOT_DEV_NATURAL_CODE==="true",groupEnabled:()=>process.env.BOT_DEV_GROUP_RUNTIME==="true",botName:getBotName,dispatch:ctx=>require("./aiConsoleRouter").processConsoleMessage(ctx)});
const cache=new Map();
function mediaRecovery(ctx,error,kind){
    const recovery=require("./aiResponseRecovery");
    return recovery.mediaRecoveryText(error,kind,{style:recovery.recoveryStyle(ctx)});
}
async function stickerBytes(style){
    if(!cache.has(style)){
        const eyes=style==="silencio"
            ? '<path d="M75 108h40m26 0h40" stroke="#382c25" stroke-width="9" stroke-linecap="round"/>'
            : '<path d="M75 95l40 9m26 0 40-9" stroke="#382c25" stroke-width="9" stroke-linecap="round"/><ellipse cx="97" cy="117" rx="8" ry="10"/><ellipse cx="160" cy="117" rx="8" ry="10"/>';
        const mouth=style==="silencio"?'<path d="M103 166h50" stroke="#382c25" stroke-width="9" stroke-linecap="round"/>':'<path d="M100 171q30 12 58-14" fill="none" stroke="#382c25" stroke-width="9" stroke-linecap="round"/>';
        const svg='<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 256 256"><circle cx="128" cy="128" r="104" fill="#ffd462" stroke="#b98221" stroke-width="5"/>'+eyes+mouth+'</svg>';
        const bytes=await require("sharp")(Buffer.from(svg)).webp({quality:80}).toBuffer();
        cache.set(style,bytes);
    }
    return cache.get(style);
}
async function sendSticker(ctx,style){
    await ctx.sock.sendMessage(ctx.chat,{sticker:await stickerBytes(style)},{quoted:ctx.message});
}
async function answer(ctx,provider){
    return withTyping(ctx,()=>answerWithPresence(ctx,provider));
}
// A successful submission must survive a failed context write. Never turn
// this bookkeeping error into another WhatsApp response.
function rememberDelivered(...args){
    try{multimodal.complete(...args);}
    catch{console.warn("[IA:context] history_write_failed");}
}
async function answerWithPresence(ctx,provider){
    try{
        if(ctx.isGroup===true&&ctx.message?.key?.remoteJid===ctx.chat){
            const identity=require("./aiVerifiedMentions").selfIdentityAnswer(ctx,getBotName());
            if(identity){await sendText(ctx,{text:identity});return;}
        }
        const intake=require("./aiPortableAgent"),status=require("./aiTaskLedger");
        if(intake.directOwner(ctx)&&status.isTaskStatus(ctx.text,getBotName())){
            await sendText(ctx,{text:status.taskSummary(intake.taskLedger.latest(ctx))});
            return;
        }
        if(intake.directOwner(ctx)&&require("./aiClarification").shouldRoute(ctx,require("./aiClarification").clarificationStore,getBotName())){
            const result=await require("./aiFunctionCalling").runAgent({ctx,messages:[],provider,fallback:async()=>({text:"Não consegui resolver a solicitação.",provider:"local",diagnostic:true})});
            if(!result.toolDelivered)await sendText(ctx,{text:result.text});
            return;
        }
        if(require("./aiClarification").eligible(ctx))require("./aiClarification").clarificationStore.finish(ctx);
        // Explicit local review and diagnostics must not be consumed by an old media chain.
        if(intake.directOwner(ctx)&&(require("./aiExecutionReview").recallIntent(ctx.text,getBotName())||require("./aiExecutionReview").reviewIntent(ctx.text,getBotName())||require("./aiSelfDiagnostics").intent(ctx.text,getBotName())||require("./aiOperationalMemory").operationalIntent(ctx.text)||require("./aiTaskRecovery").recognizesResume(ctx.text)||require("./aiPlanPreview").previewIntent(ctx.text)||require("./aiCommandDiscovery").request(ctx.text,getBotName()))){
            const result=await require("./aiFunctionCalling").runAgent({ctx,messages:[],provider,fallback:async()=>({text:"Nenhuma ferramenta disponível para esse pedido.",provider:"local",diagnostic:true})});
            if(!result.toolDelivered)await sendText(ctx,{text:result.text});
            return;
        }
        // An explicit follow-up to a native numeric result must use the local
        // task ledger rather than a media summary or a model's recollection.
        if(intake.directOwner(ctx)&&require("./aiResultFollowup").resultFollowup(ctx.text)){
            const result=await require("./aiFunctionCalling").runAgent({ctx,messages:[],provider,fallback:async()=>({text:"O cálculo contextual não está disponível agora.",provider:"local",diagnostic:true})});
            if(!result.toolDelivered)await sendText(ctx,{text:result.text});
            return;
        }
        // Explicit native media operations take precedence over media analysis.
        if(require("./aiSemanticRouter").verifiedMediaIntent(ctx,getBotName())){
            const result=await require("./aiFunctionCalling").runAgent({ctx,messages:[],provider,fallback:()=>null});
            if(result){if(!result.toolDelivered)await sendText(ctx,{text:result.text});return;}
        }
        ctx=require("./aiAddressedMedia").addressedMediaContext(ctx,getBotName());
        const task=multimodal.begin(ctx);
        const freshTopic=/^(?:mudando de assunto|mudei de assunto|outro assunto|agora outro assunto|sobre outro assunto)(?:[\s,:.!?]|$)/iu.test(ctx.text.trim());
        // A self-contained preference declaration is not a request to revisit a cited error.
        const newPreference=/^(?:meu|minha) [\p{L} ]{1,50} favorit[oa] (?:é|e) [^\r\n?]{1,150}[.!]?$/iu.test(ctx.text.trim());
        const mediaOptions={history:mediaHistory(task,ctx.text)};
        // Image prompts never reach the command planner or persistent conversation history.
        const vision=require("./aiVision");
        if(vision.selectImage(ctx)){
            try{
                const result=await vision.analyzeImage(ctx,mediaOptions);
                const delivered=await sendText(ctx,personalize(ctx,result.text));
                rememberDelivered(task,"image",ctx.text,result.text,delivered);
            }catch(error){
                if(error?.code==="ai_reply_submission_uncertain"){console.warn("[IA:reply] submission_uncertain");return;}
                const errors={vision_limit:"Imagem acima do limite de análise (4 MB).",vision_format:"Não consegui ler esta imagem. Envie JPEG, PNG ou WebP estático.",vision_timeout:"O download da imagem demorou demais.",vision_busy:"Já existem análises em andamento. Tente novamente.",not_configured:"Gemini não está configurado para análise de imagens.",unauthorized:"A autenticação do Gemini falhou.",rate_limit:"O limite de solicitações do Gemini foi atingido.",timeout:"A análise da imagem demorou demais.",invalid_request:"O Gemini recusou a solicitação de análise.",model_not_found:"O modelo Gemini configurado não está disponível."};
                const info=error?.visionDiagnostic||vision.diagnostic(error,"delivery");
                console.warn("[IA:vision]",JSON.stringify(info));
                const text=Object.hasOwn(errors,error?.code)&&!["not_configured","unauthorized","rate_limit","timeout","invalid_request","model_not_found","upstream_error"].includes(error.code)?errors[error.code]:mediaRecovery(ctx,error,"image");
                if(text)await sendText(ctx,{text});
            }
            return;
        }
        // Voice notes are data only and never enter the developer or memory pipeline.
        const audio=require("./aiAudio");
        if(audio.selectAudio(ctx)){
            try{
                const result=await audio.analyzeAudio(ctx,mediaOptions);
                const delivered=await sendText(ctx,personalize(ctx,result.text));
                rememberDelivered(task,"audio",ctx.text,result.text,delivered);
            }catch(error){
                if(error?.code==="ai_reply_submission_uncertain"){console.warn("[IA:reply] submission_uncertain");return;}
                const errors={audio_limit:"Áudio acima do limite de 1 MB ou 60 segundos.",audio_format:"Não consegui ler este formato de áudio.",audio_container:"Não reconheci o formato do arquivo de voz.",audio_decode:"Não consegui decodificar este áudio.",vision_format:"Não consegui acessar a mídia no WhatsApp.",audio_timeout:"O download do áudio demorou demais.",audio_busy:"Já existem análises de áudio em andamento. Tente novamente.",not_configured:"Gemini não está configurado para análise de áudio."};
                console.warn("[IA:audio]",Object.hasOwn(errors,error?.code)?error.code:"provider_error");
                const text=Object.hasOwn(errors,error?.code)&&!["not_configured","unauthorized","rate_limit","timeout","invalid_request","model_not_found","upstream_error"].includes(error.code)?errors[error.code]:mediaRecovery(ctx,error,"audio");
                if(text)await sendText(ctx,{text});
            }
            return;
        }
        // PDF requests are isolated from developer tools and persistent history.
        const document=require("./aiDocument");
        if(document.selectDocument(ctx)){
            try{
                const result=await document.analyzeDocument(ctx,mediaOptions);
                const delivered=await sendText(ctx,personalize(ctx,result.text));
                rememberDelivered(task,"document",ctx.text,result.text,delivered);
            }catch(error){
                if(error?.code==="ai_reply_submission_uncertain"){console.warn("[IA:reply] submission_uncertain");return;}
                const errors={document_limit:"O PDF excede o limite de 8 MiB.",document_format:"Não consegui ler o arquivo. Envie um PDF válido.",vision_format:"Não consegui acessar o arquivo no WhatsApp.",document_timeout:"O download do PDF demorou demais.",document_busy:"Já existem análises de documentos em andamento. Tente novamente.",not_configured:"Gemini não está configurado para análise de documentos.",rate_limit:"O limite temporário de solicitações do Gemini foi atingido.",upstream_error:"O Gemini está temporariamente indisponível para análise do PDF.",timeout:"A análise do PDF demorou demais.",model_not_found:"O modelo Gemini configurado não está disponível."};
                console.warn("[IA:document]",JSON.stringify(vision.diagnostic(error,"provider")));
                const text=Object.hasOwn(errors,error?.code)&&!["not_configured","unauthorized","rate_limit","timeout","invalid_request","model_not_found","upstream_error"].includes(error.code)?errors[error.code]:mediaRecovery(ctx,error,"document");
                if(text)await sendText(ctx,{text});
            }
            return;
        }
        // Video analysis is isolated from the developer and memory pipelines.
        const video=require("./aiVideo");
        if(video.selectVideo(ctx)){
            try{
                const result=await video.analyzeVideo(ctx,mediaOptions);
                const delivered=await sendText(ctx,personalize(ctx,result.text));
                rememberDelivered(task,"video",ctx.text,result.text,delivered);
            }catch(error){
                if(error?.code==="ai_reply_submission_uncertain"){console.warn("[IA:reply] submission_uncertain");return;}
                const errors={video_limit:"O vídeo excede o limite de 4 MB ou 60 segundos.",video_format:"Não consegui ler o vídeo. Envie um MP4 comum.",vision_format:"Não consegui acessar o vídeo no WhatsApp.",video_timeout:"O download do vídeo demorou demais.",video_busy:"Já existe uma análise de vídeo em andamento. Tente novamente.",not_configured:"Gemini não está configurado para análise de vídeos.",invalid_request:"O modelo recusou a análise de vídeo. Se você pediu uma linha do tempo detalhada, tente uma análise geral.",rate_limit:"O limite temporário de solicitações da IA foi atingido.",timeout:"A análise do vídeo demorou demais.",model_not_found:"O modelo configurado não está disponível."};
                console.warn("[IA:video]",Object.hasOwn(errors,error?.code)?error.code:"provider_error");
                const text=Object.hasOwn(errors,error?.code)&&!["not_configured","unauthorized","rate_limit","timeout","invalid_request","model_not_found","upstream_error"].includes(error.code)?errors[error.code]:mediaRecovery(ctx,error,"video");
                if(text)await sendText(ctx,{text});
            }
            return;
        }
        const artifact=require("./aiTextArtifact");
        if(artifact.requestFor(ctx,ctx.text)){
            try{
                const result=await artifact.answerArtifact(ctx,ctx.text,task,provider);
                if(result.kind==="artifact"){
                    const delivered=await artifact.deliverArtifact(ctx,result);
                    rememberDelivered(task,"artifact",ctx.text,result.text,delivered,result);
                }else await sendText(ctx,{text:result.text});
            }catch(error){
                if(error?.code==="ai_reply_submission_uncertain"){console.warn("[IA:artifact] submission_uncertain");return;}
                const text=mediaRecovery(ctx,error,"artifact");
                if(text)await sendText(ctx,{text});
            }
            return;
        }
        // A stripped original quote is never silently substituted with the latest unrelated media.
        if(missingMediaReference(task,ctx.text)){
            await sendText(ctx,{text:"Não recebi o conteúdo da mídia citada nem encontrei uma análise anterior dela. Reenvia o arquivo pra eu conferir."});
            return;
        }
        // Explicit local help uses the existing native menu, without calling a model.
        const directText=ctx.message?.message?.conversation||ctx.message?.message?.extendedTextMessage?.text;
        if(!task?.referenced&&typeof directText==="string"&&directText.trim()===ctx.text.trim()&&await require("./aiRichMenu").richMenu.open(ctx))return;
        // Explicit programming responses are text-only and bypass the native tool planner.
        const code=require("./aiCodeAnswer");
        if(code.wantsCode(ctx,task)){
            try{
                const result=await code.answerCode(ctx,task,provider);
                const delivery=await code.deliverCode(ctx,result.text);
                rememberDelivered(task,"code",ctx.text,result.text,delivery);
            }catch(error){
                if(error?.code==="ai_reply_submission_uncertain"){console.warn("[IA:code] submission_uncertain");return;}
                const recovery=require("./aiResponseRecovery");
                console.warn("[IA:code] "+JSON.stringify({codes:recovery.failureCodes(error)}));
                const text=recovery.recoveryText(error,{kind:"code",question:ctx.text,style:recovery.recoveryStyle(ctx)});
                if(text)await sendText(ctx,{text});
            }
            return;
        }
        // Explicit utility sequences in a quoted bot reply are independent of the quote.
        // The agent independently verifies the owner, quote, current body and reviewed tools.
        if(ctx.message?.message?.extendedTextMessage?.contextInfo?.quotedMessage){
            const result=await require("./aiFunctionCalling").runAgent({ctx,messages:[],provider,quotedSequenceOnly:true,fallback:()=>null});
            if(result){if(!result.toolDelivered)await sendText(ctx,{text:result.text});return;}
        }
        // Contextual media follow-ups are data-only, never routed to developer tools.
        const priorCode= freshTopic||newPreference?null:task?.referenced?.kind==="code"?task.referenced:code.recentCode(ctx,task,ctx.text);
        const contextualTask=freshTopic||newPreference?null:priorCode?{...task,referenced:priorCode}:task;
        const quoted=freshTopic||newPreference||contextualTask?.referenced?"":require("./aiLocalVoiceReply").quotedBotText(ctx);
        if(quoted){
            const result=await require("./aiLocalVoiceReply").answerQuotedText(ctx,ctx.text,provider);
            const delivered=await sendText(ctx,personalize(ctx,result.text));
            rememberDelivered(task,"text",ctx.text,result.text,delivered);
            return;
        }
        if(!freshTopic&&!newPreference&&isFollowup(contextualTask,ctx.text)){
            const result=await answerFollowup(contextualTask,ctx.text,{ask:messages=>require("./aiProviders").askWithFallback(provider,messages,["openrouter","nvidia"])});
            const delivered=await sendText(ctx,personalize(ctx,result.text));
            rememberDelivered(task,"text",ctx.text,result.text,delivered,undefined,{contextual:result.provider!=="local",anchored:explicitContext(contextualTask,ctx.text)});
            return;
        }
        if(await naturalDeveloper(ctx))return;
        // Informational choices use a single isolated model call, never the developer agent.
        if(await require("./aiRichResponse").richResponse(ctx,provider))return;
        await askConversation({...ctx,provider,text:String(ctx.text).trim().slice(0,4000),fallback:["openrouter","nvidia"],freshTopic:freshTopic||newPreference,agentContext:freshTopic||newPreference?null:ctx,deliverResult:async result=>{
            // Native tools maintain their own receipts, not a fabricated text turn.
            if(result.toolDelivered)return false;
            const payload=result.diagnostic?{text:result.text}:personalize(ctx,result.text);
            let delivery;
            if(process.env.BOT_AI_PROGRESSIVE_TEXT==="true"&&!result.diagnostic){
                delivery=await require("./aiProgressiveDelivery").deliver(ctx,payload.text,{mentions:payload.mentions});
                if(!delivery.ok)return false;
            }else delivery=await sendText(ctx,payload);
            const key=delivery?.key;
            const verified=key?.fromMe===true&&key.remoteJid===ctx.chat&&typeof key.id==="string"&&Boolean(key.id);
            if(verified&&result.contextSafe===true&&!result.diagnostic)rememberDelivered(task,"text",ctx.text,result.text,delivery);
            return verified;
        }});
    }catch(error){
        if(error?.code==="ai_reply_submission_uncertain"){console.warn("[IA:reply] submission_uncertain");return;}
        const recovery=require("./aiResponseRecovery");
        console.error("[IA:chatbot]",JSON.stringify({codes:recovery.failureCodes(error)}));
        const text=recovery.recoveryText(error,{question:ctx.text,style:recovery.recoveryStyle(ctx)});
        if(text)await sendText(ctx,{text});
    }
}
const route=createRouter({settings,allow,botName:getBotName,getMode,answer,sendSticker,onCapacity:ctx=>sendText(ctx,{text:"O servidor está ocupado neste momento. Não iniciei esse pedido."})});
async function processNaturalMessage(ctx){
    try{
        // Only a real group-owner turn can enter the Meta invitation route.
        // Keep private, ordinary-member and command routing independent.
        if(ctx.isGroup===true&&ctx.isOwner===true&&!ctx.isCommand&&!ctx.isInternal&&!ctx.aiToolCall&&await require("./aiMetaConversation").natural(ctx))return true;
        return await route(ctx);
    }
    catch(error){console.error("[IA:chatbot]",error.code||"internal_error");return false;}
}
module.exports={processNaturalMessage,stickerBytes};
