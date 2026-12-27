"use strict";
const {allowed}=require("./aiDeveloperInspector");
const {allowedOwnerChat}=require("./aiOwnerChatAccess");
function cell(v,max=300){
    if(typeof v!=="string"&&typeof v!=="number")throw Error("invalid_cell");
    const s=String(v).replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g," ").trim();
    if(!s||s.length>max)throw Error("invalid_cell");
    return s;
}
function table(title,headers,rows,description=""){
    if(!Array.isArray(headers)||headers.length<2||headers.length>4||!Array.isArray(rows)||rows.length<1||rows.length>12||rows.some(r=>!Array.isArray(r)||r.length!==headers.length))throw Error("invalid_table");
    const t={title:cell(title,100),headers:headers.map(h=>cell(h,60)),rows:rows.map(r=>r.map(v=>cell(v))),description:description?cell(description,500):""};
    if(JSON.stringify(t).length>5000)throw Error("table_too_large");
    return t;
}
function plain(t){return [t.title,t.description,...t.rows.map(r=>r.map((v,i)=>t.headers[i]+": "+v).join(" | "))].filter(Boolean).join("\n");}
function buildNative(t,proto){
    const raw={richResponseMessage:{messageType:1,submessages:[
        {messageType:2,messageText:[t.title,t.description].filter(Boolean).join("\n")},
        {messageType:4,tableMetadata:{rows:[{isHeading:true,items:t.headers},...t.rows.map(items=>({isHeading:false,items}))]}}
    ]}};
    const encoded=proto.Message.encode(proto.Message.fromObject(raw)).finish();
    const decoded=proto.Message.decode(encoded);
    const rows=decoded.richResponseMessage?.submessages?.[1]?.tableMetadata?.rows;
    if(!rows||rows.length!==t.rows.length+1||!rows[0].isHeading||JSON.stringify(rows.map(r=>r.items))!==JSON.stringify([t.headers,...t.rows]))throw Error("unsupported_native_table");
    return decoded;
}
async function sendTable(ctx,t,{enabled=process.env.BOT_RICH_TABLES==="true",baileys,groupSafe=false,env=process.env,getPilot=()=>require("./gitplogTablePilot").pilot,getRegistry=()=>require("./gitplogPublicPoll").registry}={}){
    // Structured data is trusted application output, never an arbitrary model-supplied protocol object.
    t=table(t.title,t.headers,t.rows,t.description);
    if(ctx.isGroup===true&&!(groupSafe===true&&allowedOwnerChat(ctx)))throw Error("private_table_only");
    const fallback=async()=>{await ctx.reply(plain(t));return "plain";};
    if(!enabled||!allowedOwnerChat(ctx))return fallback();
    const pilot=getPilot(),registry=getRegistry();
    const provider=require("./gitplogPollRouting").providerFor(ctx,{registry,env});
    if(provider!=="baileys"||pilot.has(ctx.sock)){
        if(provider==="unbound")return fallback();
        const submit=pilot.prepareReport(ctx,t);
        if(!submit)return fallback();
        // Once native submission begins, never send a second representation.
        await submit();
        return "native_submitted";
    }
    if(typeof ctx.sock?.relayMessage!=="function"||!ctx.sock.user?.id)return fallback();
    let message;
    try{
        const lib=baileys||require("@whiskeysockets/baileys");
        message=lib.generateWAMessageFromContent(ctx.chat,buildNative(t,lib.proto),{userJid:ctx.sock.user.id});
        if(!message?.key?.id||message.key.remoteJid!==ctx.chat||!message.message?.richResponseMessage)throw Error("unsupported_native_table");
    }catch{return fallback();}
    // No resend after relay begins: delivery may be uncertain.
    await ctx.sock.relayMessage(ctx.chat,message.message,{messageId:message.key.id});
    return "native_submitted";
}
function reportTable(title,lines){
    const rows=lines.map((line,i)=>{
        const split=line.indexOf(": ");
        return split>0?[line.slice(0,split),line.slice(split+2)]:["Nota "+(i+1),line];
    });
    return table(title,["Campo","Valor"],rows);
}
module.exports={table,plain,buildNative,sendTable,reportTable};
