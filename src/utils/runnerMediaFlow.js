"use strict";
const {randomUUID}=require("node:crypto");
const {createClient}=require("./runnerMediaClient");
const {downloadExternalAudio,isExternalAudioEnabled,isAuthorizedExternal}=require("./playYoutubeAudio");
const TYPES={audio:"mp3",document:"mp3",video:"mp4"};
const TOKEN=/^[a-f0-9]{32}$/;
function createFlow({clientFactory=createClient,onDemandEnabled=process.env.RUNNER_MEDIA_ON_DEMAND==='true',externalAudioEnabled=isExternalAudioEnabled(),downloadExternal=downloadExternalAudio,authorizeExternal=isAuthorizedExternal,now=Date.now,ttlMs=300000,maxMenus=500,maxActive=1}={}){
 const menus=new Map();let active=0;
 function same(ctx,m){return Boolean(ctx.chat&&ctx.sender&&ctx.sock&&ctx.chat===m.chat&&ctx.sender===m.sender&&ctx.sock===m.sock&&ctx.sessionId===m.sessionId);}
 function sweep(){for(const [k,m] of menus)if(m.expires<=now())menus.delete(k);}
 function reply(ctx,s){return ctx.replyNYX(s,"bot");}
 function message(e){
   if(e?.code==="EXTERNAL_NOT_AUTHORIZED")return "❌ Mídia sem autorização atual de envio.";
   if(e?.code==="YTMP3_DOWNLOAD_FAILED")return "❌ O provedor de áudio não conseguiu entregar o áudio dessa faixa.";
   if(e?.code==="YTMP3_INVALID_AUDIO")return "❌ Não consegui validar o MP3 recebido do provedor.";
   if(e?.status===403||e?.status===404)return "❌ Mídia indisponível ou sem autorização atual.";
   if(e?.status===429)return "⏳ Limite de processamento atingido. Tente novamente mais tarde.";
   if(e?.code==="PENDING")return "⏳ O processamento ainda não terminou. Não reenviamos o job automaticamente.";
   if(e?.code==="CONFIG"||e?.status===401)return "❌ Serviço de mídia ainda não configurado.";
   return "❌ Não consegui concluir a operação de mídia agora.";
 }
 async function search(ctx,render,renderPreview){
   const q=(Array.isArray(ctx.args)?ctx.args:[]).join(" ").trim();
   if(!q||q.length>200)return reply(ctx,"🎵 Uso: "+ctx.prefix+"play nome da faixa (até 200 caracteres).");
   if(!ctx.chat||!ctx.sender||!ctx.sock)return reply(ctx,"❌ Contexto inválido.");
   try{
     const client=clientFactory();
     // Search the requested catalogue before attempting any file acquisition.
     // A missing downloadable file must never hide the first YouTube result.
     let primary=null, checkedYoutube=false;
     if(onDemandEnabled&&typeof client.youtubeMetadata==="function"){
       checkedYoutube=true;
       try{const found=await client.youtubeMetadata(q);primary=found[0]||null;}catch{}
     }
     let results=[], acquisitionUnavailable=false;
     if(primary){
       await reply(ctx,"🔎 Verificando disponibilidade da faixa...");
       try{if(typeof client.resolveExternal==="function")results=(await client.resolveExternal(primary.link)).map(track=>({...track,videoLink:primary.link}));}
       catch(error){if(error?.code!=="UNMAPPED_VIDEO"&&error?.status!==404)acquisitionUnavailable=true;}
       if(!results.length){
         const caption="🎵 "+primary.title+(primary.artist?" — "+primary.artist:"")+"\n"+primary.link+"\n\n"+(acquisitionUnavailable?"Serviço de áudio temporariamente indisponível.":"Áudio indisponível para envio. Abra o link para ouvir.");
         if(typeof renderPreview==="function"&&await renderPreview(ctx,primary,caption))return;
         return reply(ctx,caption);
       }
     }else results=await client.search(q);
     if(!results.length&&onDemandEnabled&&typeof client.resolveQuery==="function"){
       await reply(ctx,"🔎 Buscando a faixa no serviço de mídia...");
       try{results=await client.resolveQuery(q);}
       catch(error){
         if(error?.status!==503)throw error;
         acquisitionUnavailable=true;
       }
     }
     if(!results.length){
       // Discover the most relevant official result only when no local file exists.
       // Resolve only the first video, through a reviewed source on the engine.
       let external=[];try{if(!checkedYoutube&&typeof client.youtubeMetadata==="function")external=await client.youtubeMetadata(q);}catch{}
       if(external.length){
         const first=external[0];
         let unavailableMessage=acquisitionUnavailable?"O serviço de aquisição está temporariamente indisponível.":"O arquivo não está disponível para envio pelo bot.";
         if(!acquisitionUnavailable&&typeof client.resolveExternal==="function"){
           try{results=(await client.resolveExternal(first.link)).map(track=>({...track,videoLink:first.link}));}
           catch(error){
             if(error.code==="UNMAPPED_VIDEO"){
               if(externalAudioEnabled&&!onDemandEnabled&&authorizeExternal(first.link))results=[{title:first.title,artist:first.artist,externalLink:first.link,formats:["mp3"]}];
               else unavailableMessage=onDemandEnabled?"O arquivo não está disponível no Media Engine.":externalAudioEnabled?"O arquivo não possui autorização de envio neste bot.":"O envio de áudio externo está desativado neste bot.";
             }else if(error.status!==404)throw error;
           }
         }
         if(!results.length){
           const caption="🎵 Resultado de pesquisa no YouTube:\n"+first.title+(first.artist?" — "+first.artist:"")+"\n"+first.link+"\n\n"+unavailableMessage;
           if(typeof renderPreview==="function"&&await renderPreview(ctx,first,caption))return;
           return reply(ctx,caption);
         }
       }else{
         let suggestions=[];try{suggestions=await client.metadata(q);}catch{}
         const lines=(onDemandEnabled?suggestions.slice(0,1):suggestions).map(t=>("• "+t.title+(t.artist?" — "+t.artist:"")));
         return reply(ctx,(acquisitionUnavailable?"O serviço de aquisição está temporariamente indisponível.":"Nenhum arquivo autorizado disponível na biblioteca. A pesquisa de metadados não fornece áudio.")+(lines.length?"\n\nResultados de catálogo:\n"+lines.join("\n"):""));
       }
     }
     const track=results[0];sweep();
     while(menus.size>=maxMenus)menus.delete(menus.keys().next().value);
     const token=randomUUID().replace(/-/g,"");
     const types=Object.keys(TYPES).filter(k=>track.formats.includes(TYPES[k]));
     menus.set(token,{track,types,chat:ctx.chat,sender:ctx.sender,sock:ctx.sock,sessionId:ctx.sessionId,expires:now()+ttlMs});
     try{await render(ctx,track,types,token,results.length);}catch(e){menus.delete(token);throw e;}
   }catch(e){await reply(ctx,message(e));}
 }
 async function choose(ctx,send){
   const [type,token,...rest]=ctx.args||[];
   sweep();
   const m=typeof token==="string"&&TOKEN.test(token)?menus.get(token):null;
   if(rest.length||!m||!same(ctx,m)||!m.types.includes(type))return reply(ctx,"❌ Opção inválida ou expirada. Faça uma nova pesquisa com "+ctx.prefix+"play.");
   if(active>=maxActive)return reply(ctx,"⏳ Já existe um processamento ativo. Tente novamente em instantes.");
   // Consume once, before any await. No duplicate POST for repeated buttons.
   menus.delete(token);active++;
   try{
     await reply(ctx,"⏳ Preparando a mídia...");
     if(m.track.externalLink&&!authorizeExternal(m.track.externalLink))throw Object.assign(Error("External source not authorized"),{code:"EXTERNAL_NOT_AUTHORIZED"});
     const file=m.track.externalLink ? await downloadExternal(m.track.externalLink) : await clientFactory().convert(m.track.id,TYPES[type]);
     const name=m.track.title.replace(/[\\/:*?"<>|\r\n\x00-\x1f]/g,"_").slice(0,100)||"runner-media";
     const fileName=name+"."+file.format;
     const payload={mimetype:file.mimetype,fileName};
     if(type==="document"){payload.document=file.buffer;payload.caption="📄 "+m.track.title;}
     else if(type==="audio"){payload.audio=file.buffer;payload.ptt=false;}
     else{payload.video=file.buffer;payload.caption="🎬 "+m.track.title;}
     await send(ctx.sock,ctx.chat,payload,ctx.message);
   }catch(e){await reply(ctx,message(e));}
   finally{active--;}
 }
 return {search,choose};
}
const flow=createFlow();
module.exports={createFlow,flow};
