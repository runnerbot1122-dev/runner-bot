"use strict";
// A bounded declarative carousel adapter for fixed help and generated informational cards.
// No arbitrary media URLs, paths, commands or remote destinations.
const {validateMenu}=require("./aiCommandTest");
const ART=Object.freeze({
    image:Object.freeze({bg:"#164e63",title:"Imagens e OCR",icon:'<rect x="240" y="100" width="240" height="150" rx="18"/><circle cx="300" cy="145" r="18"/><path d="M250 230l80-65 48 44 43-36 49 57"/>'}),
    voice:Object.freeze({bg:"#312e81",title:"Conversação por voz",icon:'<rect x="330" y="85" width="60" height="112" rx="30"/><path d="M305 165v12a55 55 0 00110 0v-12M360 232v40m-40 0h80"/>'}),
    pdf:Object.freeze({bg:"#7f1d1d",title:"Documentos PDF",icon:'<path d="M310 80h85l45 45v145H310zM395 80v45h45M333 171h84m-84 29h84m-84 29h55"/>'}),
    video:Object.freeze({bg:"#14532d",title:"Análise de vídeos",icon:'<rect x="238" y="100" width="244" height="160" rx="18"/><path d="M337 137l77 43-77 43z"/>'}),
    context:Object.freeze({bg:"#334155",title:"Contexto multimodal",icon:'<rect x="235" y="100" width="170" height="105" rx="20"/><path d="M265 205v35l45-35M415 145h70v110h-28v28l-35-28h-80v-40"/>'})
});
function exact(value,keys){return value&&Object.getPrototypeOf(value)===Object.prototype&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));}
function clean(s,max){return typeof s==="string"&&s.trim()&&Buffer.byteLength(s,"utf8")<=max&&!/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(s);}
function generatedAsset(asset){return typeof asset==="string"&&/^option[a-e]$/.test(asset);}
function safeTitle(s){
    return clean(s,60)&&!/(?:https?:\/\/|www\.|wa\.me\/|@(?:\d{5,}|all\b))/iu.test(s);
}
function validateCarousel(input){
    if(!exact(input,["text","cards"])||!clean(input.text,300)||!Array.isArray(input.cards)||input.cards.length<2||input.cards.length>5)throw Error("invalid_carousel");
    const cards=input.cards.map(c=>{
        const generated=generatedAsset(c?.asset);
        if(!exact(c,generated?["asset","title","text","button"]:["asset","text","button"])||
            (!generated&&!Object.hasOwn(ART,c.asset))||!clean(c.text,250)||!exact(c.button,["id","label"])||c.button.id!==c.asset||
            (generated&&(!safeTitle(c.title)||c.button.label!==c.title)))throw Error("invalid_carousel");
        const button=validateMenu({text:c.text,buttons:[c.button]}).buttons[0];
        return {asset:c.asset,text:c.text,button,...(generated?{title:c.title}:{})};
    });
    if(new Set(cards.map(c=>c.asset)).size!==cards.length||cards.some(c=>generatedAsset(c.asset))&&cards.some(c=>!generatedAsset(c.asset)))throw Error("invalid_carousel");
    return {text:input.text,cards};
}
const PALETTE=["#164e63","#312e81","#7f1d1d","#14532d","#334155"];
const escapeXml=s=>s.replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[ch]));
function titleLines(title){
    const lines=[];let line="";
    for(const word of title.split(/\s+/u)){
        const chars=Array.from(word);
        while(chars.length>22){
            if(line){lines.push(line);line="";}
            lines.push(chars.splice(0,22).join(""));
        }
        const part=chars.join("");
        if(!part)continue;
        if(Array.from(line+" "+part).length>22&&line){lines.push(line);line=part;}
        else line+=(line?" ":"")+part;
    }
    if(line)lines.push(line);
    return lines;
}
async function renderGeneratedArt(asset,title){
    if(!generatedAsset(asset)||!safeTitle(title))throw Error("invalid_carousel");
    const number="abcde".indexOf(asset.at(-1))+1;
    const lines=titleLines(title);
    const font=lines.length>3?28:38;
    const step=font+10;
    const svg='<svg xmlns="http://www.w3.org/2000/svg" width="720" height="405" viewBox="0 0 720 405"><rect width="720" height="405" fill="'+PALETTE[number-1]+'"/><rect x="34" y="34" width="652" height="337" rx="24" fill="none" stroke="#ffffff" stroke-opacity=".45" stroke-width="2"/><circle cx="360" cy="92" r="35" fill="#ffffff" fill-opacity=".15"/><text x="360" y="104" text-anchor="middle" fill="#fff" font-size="34" font-family="sans-serif">'+number+'</text>'+lines.map((line,i)=>'<text x="360" y="'+(190+i*step)+'" text-anchor="middle" fill="#fff" font-size="'+font+'" font-family="sans-serif">'+escapeXml(line)+'</text>').join("")+'</svg>';
    const bytes=await require("sharp")(Buffer.from(svg)).jpeg({quality:76}).toBuffer();
    if(bytes.length>256*1024)throw Error("carousel_media_limit");
    return bytes;
}
async function renderArt(asset,title){
    if(generatedAsset(asset))return renderGeneratedArt(asset,title);
    if(!Object.hasOwn(ART,asset))throw Error("invalid_carousel");
    const a=ART[asset];
    const svg='<svg xmlns="http://www.w3.org/2000/svg" width="720" height="405" viewBox="0 0 720 405"><rect width="720" height="405" fill="'+a.bg+'"/><g stroke="#fff" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" fill="none">'+a.icon+'</g><text x="360" y="345" text-anchor="middle" fill="#fff" font-size="36" font-family="sans-serif">'+a.title+'</text></svg>';
    const bytes=await require("sharp")(Buffer.from(svg)).jpeg({quality:76}).toBuffer();
    if(bytes.length>256*1024)throw Error("carousel_media_limit");
    return bytes;
}
function buildCarousel(input,token,media,codec){
    const spec=validateCarousel(input);
    if(typeof token!=="string"||!/^[a-f0-9]{32}$/.test(token)||!Array.isArray(media)||media.length!==spec.cards.length)throw Error("invalid_carousel");
    const I=codec.Message.InteractiveMessage;
    const cards=spec.cards.map((c,i)=>{
        if(!media[i]?.imageMessage)throw Error("carousel_media_missing");
        const button={name:"quick_reply",buttonParamsJson:JSON.stringify({display_text:c.button.label,id:"rich_menu|"+token+"|"+c.button.id})};
        return I.create({header:I.Header.create({hasMediaAttachment:true,imageMessage:media[i].imageMessage}),body:I.Body.create({text:c.text}),nativeFlowMessage:I.NativeFlowMessage.create({buttons:[I.NativeFlowMessage.NativeFlowButton.create(button)],messageParamsJson:"",messageVersion:1})});
    });
    return {interactiveMessage:I.create({body:I.Body.create({text:spec.text}),carouselMessage:I.CarouselMessage.create({cards})})};
}
function verifyCarousel(content,codec){
    const decoded=codec.decode(codec.encode(codec.fromObject(content)).finish());
    const source=content.interactiveMessage,got=decoded.interactiveMessage;
    const cards=source?.carouselMessage?.cards,out=got?.carouselMessage?.cards;
    if(!Array.isArray(cards)||cards.length<2||cards.length>5||out?.length!==cards.length||got.body?.text!==source.body?.text)throw Error("carousel_codec_unavailable");
    for(let i=0;i<cards.length;i++){
        const a=cards[i],b=out[i],want=a.header?.imageMessage,have=b.header?.imageMessage;
        const ab=a.nativeFlowMessage?.buttons,bb=b.nativeFlowMessage?.buttons;
        if(!want||!have||b.header.hasMediaAttachment!==true||want.url!==have.url||want.directPath!==have.directPath||a.body?.text!==b.body?.text||ab?.length!==1||bb?.length!==1||bb[0].name!==ab[0].name||bb[0].buttonParamsJson!==ab[0].buttonParamsJson)throw Error("carousel_codec_unavailable");
    }
    return decoded;
}
async function sendRichCarousel(ctx,input,{richToken,baileys,prepareMedia,render=renderArt}={}){
    const lib=baileys||require("@whiskeysockets/baileys");
    const spec=validateCarousel(input);
    if(!/^[a-f0-9]{32}$/.test(richToken||"")||typeof ctx?.chat!=="string"||typeof ctx.sock?.user?.id!=="string"||typeof ctx.sock.relayMessage!=="function")throw Error("carousel_runtime_unavailable");
    const prepare=prepareMedia||((bytes)=>lib.prepareWAMessageMedia({image:bytes},{upload:ctx.sock.waUploadToServer}));
    const media=[];
    for(const card of spec.cards)media.push(await prepare(await render(card.asset,card.title),card.asset));
    const content=buildCarousel(spec,richToken,media,lib.proto);
    verifyCarousel(content,lib.proto.Message);
    const message=lib.generateWAMessageFromContent(ctx.chat,content,{userJid:ctx.sock.user.id});
    if(typeof message?.key?.id!=="string"||!message.message)throw Error("carousel_runtime_unavailable");
    verifyCarousel(message.message,lib.proto.Message);
    const additionalNodes=require("./sendMenuReferencia.funcionando").menuRelayNodes(ctx.chat);
    try{await ctx.sock.relayMessage(ctx.chat,message.message,{messageId:message.key.id,additionalNodes});}
    catch{throw Object.assign(Error("Rich carousel submission uncertain"),{code:"ai_reply_submission_uncertain"});}
    return {key:message.key};
}
module.exports={validateCarousel,renderArt,buildCarousel,verifyCarousel,sendRichCarousel};
