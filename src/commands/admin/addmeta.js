"use strict";
// Explicit group command only: no arbitrary target, bulk operation, or auto-add.
const META_AI_JID="867051314767696@bot";
const GROUP=/^\d+(?:-\d+)?@g\.us$/;
const names=["addmeta","addai","addmetaai","adicionarmeta"];
function containsMeta(metadata){
 return Array.isArray(metadata?.participants)&&metadata.participants.some(p=>p?.id===META_AI_JID||p?.jid===META_AI_JID);
}
function confirmed(result){
 return Array.isArray(result)&&result.length===1&&result[0]?.jid===META_AI_JID&&String(result[0].status)==="200";
}
function createCommand(){
 return {name:[...names],description:"Solicita a inclusão da Meta AI no grupo",async execute(ctx){
  if(ctx?.isGroup!==true||typeof ctx.chat!=="string"||!GROUP.test(ctx.chat)||ctx.message?.key?.remoteJid!==ctx.chat||ctx.message.key.fromMe!==false){await ctx.reply("❌ Este comando funciona apenas em grupos.");return {ok:false};}
  if(!(ctx.isAdmin===true||ctx.isOwner===true||ctx.isMaster===true)||ctx.isInternal||ctx.aiToolCall===true){await ctx.reply("❌ Apenas administradores ou donos podem usar este comando.");return {ok:false};}
  if(ctx.args?.length){await ctx.reply("Use "+ctx.prefix+"addmeta sem argumentos.");return {ok:false};}
  const sock=ctx.sock,chat=ctx.chat;
  if(typeof sock?.groupParticipantsUpdate!=="function"){await ctx.reply("❌ A inclusão de participantes não está disponível.");return {ok:false};}
  async function present(){try{return containsMeta(await sock.groupMetadata(chat));}catch{return false;}}
  if(await present()){await ctx.reply("ℹ️ A Meta AI já está neste grupo.");return {ok:true,status:"already_present"};}
  let result;
  try{result=await sock.groupParticipantsUpdate(chat,[META_AI_JID],"add");}
  catch{await ctx.reply("❌ Não foi possível confirmar a inclusão da Meta AI. Verifique se o bot é admin e se o recurso está disponível no grupo.");return {ok:false};}
  if(confirmed(result)||await present()){
   await ctx.reply("✅ Meta AI foi adicionada ao grupo com sucesso.");
   return {ok:true,status:"added"};
  }
  await ctx.reply("❌ O WhatsApp não confirmou a inclusão da Meta AI. Verifique as permissões e a disponibilidade do recurso.");
  return {ok:false,status:"unconfirmed"};
 }};
}
module.exports=createCommand();
