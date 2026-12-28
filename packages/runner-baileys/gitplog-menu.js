"use strict";
// Original adapter for a menu with an inline JPEG header and reply buttons.
// Uses the actual selected SDK codec; never alters session or socket identity.
const BUTTONS=Object.freeze([Object.freeze({id:"menudono",text:"Dev"}),Object.freeze({id:"menuprincipal",text:"Lista"}),Object.freeze({id:"menuia",text:"IA"})]);
function clean(value,max){
 return typeof value==="string"&&value.trim()&&Buffer.byteLength(value,"utf8")<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value);
}
function validate(input){
 if(!input||!clean(input.title,100)||!clean(input.subtitle,160)||!clean(input.text,600)||!Buffer.isBuffer(input.thumbnail)||input.thumbnail.length<4||input.thumbnail.length>65536||input.thumbnail[0]!==255||input.thumbnail[1]!==216||input.thumbnail[2]!==255||input.thumbnail.at(-2)!==255||input.thumbnail.at(-1)!==217)throw Error("menu_card_invalid");
 return {title:input.title,subtitle:input.subtitle,text:input.text,thumbnail:Buffer.from(input.thumbnail),buttons:BUTTONS.map(x=>({...x}))};
}
function buildContent(input,codec){
 const card=validate(input);
 const B=codec?.Message?.ButtonsMessage;
 const M=codec?.Message;
 if(typeof M?.encode!=="function"||typeof M?.decode!=="function"||typeof M?.fromObject!=="function"||!B)throw Error("menu_card_codec_unavailable");
 const content={buttonsMessage:{
  headerType:B.HeaderType?.LOCATION??6,
  locationMessage:{degreesLatitude:0,degreesLongitude:0,name:card.title,address:card.subtitle,jpegThumbnail:card.thumbnail},
  contentText:card.text,
  buttons:card.buttons.map(b=>({buttonId:b.id,buttonText:{displayText:b.text},type:B.Button?.Type?.RESPONSE??1}))
 }};
 const decoded=M.decode(M.encode(M.fromObject(content)).finish()).buttonsMessage;
 if(!decoded||decoded.headerType!==content.buttonsMessage.headerType||decoded.contentText!==card.text||decoded.locationMessage?.name!==card.title||decoded.locationMessage?.address!==card.subtitle||!Buffer.from(decoded.locationMessage?.jpegThumbnail||[]).equals(card.thumbnail)||decoded.buttons?.length!==card.buttons.length||decoded.buttons.some((b,i)=>b.buttonId!==card.buttons[i].id||b.buttonText?.displayText!==card.buttons[i].text))throw Error("menu_card_codec_mismatch");
 return content;
}
// The real Gitplog socket helper is a separate provider contract. Call only on
// a socket supplied by an independently verified Gitplog runtime. No fallback
// after dispatch; the library may already have submitted the message.
function createGitplogMenuAdapter(socket,{verified=false}={}){
 const helper=verified&&typeof socket?.sendLocationButtonCard==="function"?socket.sendLocationButtonCard:null;
 return Object.freeze({available:!!helper,async send(jid,input){
  if(!helper||typeof jid!=="string"||!/^[0-9]+(?:-[0-9]+)?@(s\.whatsapp\.net|lid|g\.us)$/.test(jid))throw Error("gitplog_menu_unavailable");
  const card=validate(input);
  return helper.call(socket,jid,{...card,latitude:0,longitude:0});
 }});
}

function buildImageContent(input,imageMessage,codec){
 const card=validate(input),M=codec?.Message,B=M?.ButtonsMessage;
 if(!M?.encode||!M?.decode||!M?.fromObject||!B||!imageMessage?.mediaKey||!imageMessage?.fileSha256||!imageMessage?.fileEncSha256||!imageMessage?.directPath||!imageMessage?.url)throw Error("menu_card_image_media_invalid");
 const content={buttonsMessage:{headerType:B.HeaderType?.IMAGE??4,imageMessage,contentText:[card.title,card.subtitle,"",card.text].join("\n"),buttons:card.buttons.map(b=>({buttonId:b.id,buttonText:{displayText:b.text},type:B.Button?.Type?.RESPONSE??1}))}};
 const decoded=M.decode(M.encode(M.fromObject(content)).finish()).buttonsMessage;
 if(!decoded?.imageMessage||decoded.locationMessage||decoded.headerType!==content.buttonsMessage.headerType||decoded.contentText!==content.buttonsMessage.contentText||decoded.imageMessage.directPath!==imageMessage.directPath||!Buffer.from(decoded.imageMessage.fileSha256||[]).equals(Buffer.from(imageMessage.fileSha256))||decoded.buttons?.length!==card.buttons.length||decoded.buttons.some((b,i)=>b.buttonId!==card.buttons[i].id||b.buttonText?.displayText!==card.buttons[i].text))throw Error("menu_card_image_codec_mismatch");
 return content;
}

function buildQuickCard(input,imageMessage,codec){
 const card=validate(input),M=codec?.Message,I=M?.InteractiveMessage;
 if(!I?.Header||!I?.NativeFlowMessage||!I?.Body||!imageMessage?.mediaKey||!imageMessage?.fileSha256||!imageMessage?.fileEncSha256||!imageMessage?.directPath||!imageMessage?.url)throw Error("menu_card_image_media_invalid");
 const buttons=card.buttons.slice(0,2).map(b=>({name:"quick_reply",buttonParamsJson:JSON.stringify({id:b.id,display_text:b.text})}));
 const content={interactiveMessage:I.create({header:I.Header.create({title:card.title,subtitle:card.subtitle,hasMediaAttachment:true,imageMessage}),body:I.Body.create({text:card.text}),nativeFlowMessage:I.NativeFlowMessage.create({buttons,messageParamsJson:"",messageVersion:1})})};
 verifyQuickCard(content,codec);
 return content;
}
function verifyQuickCard(content,codec){
 const M=codec.Message,source=content.interactiveMessage,out=M.decode(M.encode(M.fromObject(content)).finish()).interactiveMessage;
 const a=source?.header,b=out?.header,buttons=source?.nativeFlowMessage?.buttons,decoded=out?.nativeFlowMessage?.buttons;
 if(!a?.imageMessage||!b?.imageMessage||b.hasMediaAttachment!==true||a.title!==b.title||a.subtitle!==b.subtitle||a.imageMessage.directPath!==b.imageMessage.directPath||!Buffer.from(a.imageMessage.fileSha256||[]).equals(Buffer.from(b.imageMessage.fileSha256||[]))||source.body?.text!==out.body?.text||buttons?.length!==2||decoded?.length!==2||decoded.some((v,i)=>v.name!=="quick_reply"||v.buttonParamsJson!==buttons[i].buttonParamsJson||JSON.parse(v.buttonParamsJson).id!==BUTTONS[i].id))throw Error("menu_card_quick_codec_mismatch");
 return out;
}
module.exports={BUTTONS,validate,buildContent,buildImageContent,buildQuickCard,verifyQuickCard,createGitplogMenuAdapter};
