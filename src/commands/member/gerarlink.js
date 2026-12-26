const axios = require("axios");
const FormData = require("form-data");
const { downloadContentFromMessage } = require("@whiskeysockets/baileys");
const reply = require("../../utils/replyNYX");
const { getSoundStickerKit } = require("../../utils/soundStickerKit");
const {MAX_UPLOAD_SIZE,selectPublicMedia,readLimitedMedia,catboxUrl,pollImageCompatible}=require("../../utils/publicMediaLink");
function extensionFor(type, mimetype = "") {
    const mime = String(mimetype).toLowerCase();
    const byMime = {
        "image/jpeg": ".jpg",
        "image/png": ".png",
        "image/webp": ".webp",
        "video/mp4": ".mp4",
        "audio/mpeg": ".mp3",
        "audio/ogg": ".ogg",
        "application/pdf": ".pdf"
    };

    if (byMime[mime]) return byMime[mime];
    if (type === "imageMessage") return ".jpg";
    if (type === "videoMessage") return ".mp4";
    if (type === "audioMessage") return ".mp3";
    if (type === "stickerMessage") return ".webp";
    return ".bin";
}

function fileNameFor(type, content) {
    const original = typeof content?.fileName==="string"?content.fileName:"";
    if (original && /^[A-Za-z0-9_. -]{1,100}$/.test(original) && !/^\.+$/.test(original)) return original;
    return `runnerbot${extensionFor(type, content?.mimetype)}`;
}


let active=0;
// Never expose request headers, response bodies, URLs, media or raw exceptions.
function failureCode(error,stage){
 if(error?.message==="media_size_limit")return "MEDIA_SIZE";
 if(stage==="upload"){
  if(error?.message==="invalid_upload_url")return "CATBOX_INVALID_RESPONSE";
  const status=error?.response?.status;
  if(Number.isInteger(status)&&status>=300&&status<=599)return "CATBOX_HTTP_"+status;
  const code=error?.code;
  if(["ENOTFOUND","EAI_AGAIN","ECONNREFUSED","ECONNRESET","ETIMEDOUT","ECONNABORTED","EHOSTUNREACH","ENETUNREACH","ERR_TLS_CERT_ALTNAME_INVALID","CERT_HAS_EXPIRED","UNABLE_TO_VERIFY_LEAF_SIGNATURE","SELF_SIGNED_CERT_IN_CHAIN"].includes(code))return "CATBOX_"+code;
  return "CATBOX_UPLOAD_FAILED";
 }
 return stage==="download"?"MEDIA_DOWNLOAD_FAILED":"GERARLINK_FAILED";
}
async function upload(buffer,filename,mimetype){
 if(!Buffer.isBuffer(buffer)||!buffer.length||buffer.length>MAX_UPLOAD_SIZE)throw Error("media_size_limit");
 const form=new FormData();
 form.append("reqtype","fileupload");
 form.append("fileToUpload",buffer,{filename,contentType:typeof mimetype==="string"&&/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(mimetype)?mimetype:"application/octet-stream"});
 const length=form.getLengthSync(); // All multipart parts are known-size strings or Buffers.
 if(!Number.isSafeInteger(length)||length<=0||length>MAX_UPLOAD_SIZE+1024*1024)throw Error("media_size_limit");
 const response=await axios.post("https://catbox.moe/user/api.php",form,{headers:{...form.getHeaders(),"Content-Length":length,Accept:"text/plain"},timeout:90000,maxContentLength:8192,maxBodyLength:MAX_UPLOAD_SIZE+1024*1024,maxRedirects:0,responseType:"text"});
 return catboxUrl(response.data);
}
module.exports={
 name:["gerarlink"],
 description:"Gera um link público para mídia própria ou autorizada",
 async execute(ctx){
  const say=text=>reply(ctx,text,"bot");
  let media;
  try{media=selectPublicMedia(ctx.message);}
  catch{return say("❌ Mídia temporária, de visualização única ou inválida não pode ser publicada.");}
  if(!media)return say(`🔗 Envie uma mídia própria ou responda a uma mídia autorizada com ${ctx.prefix}gerarlink. O arquivo ficará público no Catbox.`);
  if(active>=2)return say("⏳ Já existem uploads em andamento. Tente mais tarde.");
  active++;
  let stage="download";
  try{
   try{await ctx.react("🔗");}catch{}
   const buffer=await readLimitedMedia(media,downloadContentFromMessage);
   const mime=media.content?.mimetype||"application/octet-stream";
   await ctx.reply("🔗 Publicando arquivo no Catbox...");
   stage="upload";
   const url=await upload(buffer,fileNameFor(media.type,media.content),mime);
   stage="reply";
   let result="✅ Link público gerado!\n\n🔗 "+url;
   if(pollImageCompatible(buffer,mime))result+="\n\n📊 Compatível com prévia de enquete: Nome :: "+url;
   else if(media.type==="imageMessage")result+="\n\nℹ️ Enquetes aceitam JPEG/PNG de até 2 MB.";
   if(media.type==="stickerMessage"){
    try{
     const clip=await (await getSoundStickerKit()).getStickerSound(media.content);
     if(clip?.ogg?.length){
      const soundUrl=await upload(Buffer.from(clip.ogg),"runnerbot-som.ogg","audio/ogg");
      result+="\n\n🔊 Link do áudio: "+soundUrl+"\nℹ️ O WebP sozinho não reproduz o som integrado.";
     }
    }catch{result+="\nℹ️ Não foi possível gerar o link separado do som.";}
   }
   return say(result);
  }catch(error){
   const code=failureCode(error,stage);
   console.warn("[GERARLINK]",code);
   return say(code==="MEDIA_SIZE"?"❌ A mídia deve ter no máximo 50 MB.":`❌ Não consegui gerar o link.\nDiagnóstico: ${code}`);
  }finally{active--;}
 }
};
