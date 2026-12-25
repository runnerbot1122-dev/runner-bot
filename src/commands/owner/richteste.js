"use strict";
const {runRichPilot}=require("../../utils/aiRichNativePilot");
const {getChannelContext,withChannel}=require("../../utils/responseChannelContext");
module.exports={name:"richteste",description:"Diagnóstico e piloto de tabela nativa AIRich (dono)",async execute(ctx){
 const send=text=>ctx.sock.sendMessage(ctx.chat,withChannel({text},getChannelContext()),{quoted:ctx.message});
 const mode=ctx.args?.[0]||"codec";
 if(ctx.args?.length>1||!["codec","enviar"].includes(mode)){await send("Uso: "+ctx.prefix+"richteste codec ou "+ctx.prefix+"richteste enviar");return {ok:false};}
 const result=await runRichPilot(ctx,mode);
 if(result.status==="submitted_unverified")return result;
 if(result.code==="submission_uncertain")return result;
 if(result.status==="encoded"){await send("AIRich — diagnóstico local\nCodec: aprovado\nSerialização: "+result.bytes+" bytes\nContexto do canal: "+(result.channel?"preservado":"não configurado")+"\nRenderização no WhatsApp: ainda não testada");return result;}
 await send("AIRich: "+({forbidden:"Teste restrito ao dono.",busy:"Teste em andamento.",codec_not_verified:"O formato não passou na validação local. Nenhuma tabela foi enviada.",relay_unavailable:"Transporte indisponível."}[result.code]||"Teste indisponível."));
 return result;
}};
