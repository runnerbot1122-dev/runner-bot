"use strict";
// Native table schema pilot, with safe readable delivery until transport is validated.
const MAX_ROWS=36,MAX_COLS=5,MAX_BYTES=12000;
function clean(value,max){
    if(typeof value==="number"&&Number.isFinite(value))value=String(value);
    if(typeof value==="boolean")value=value?"Ativado":"Desativado";
    if(typeof value!=="string"||!value.trim()||Buffer.byteLength(value,"utf8")>max||/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(value))throw Error("invalid_table_cell");
    return value.trim();
}
function validateTable(input){
    if(!input||Object.getPrototypeOf(input)!==Object.prototype||Object.keys(input).length!==3||!["title","headers","rows"].every(k=>Object.hasOwn(input,k)))throw Error("invalid_table");
    if(!Array.isArray(input.headers)||input.headers.length<2||input.headers.length>MAX_COLS||!Array.isArray(input.rows)||!input.rows.length||input.rows.length>MAX_ROWS)throw Error("invalid_table_dimensions");
    const title=clean(input.title,120),headers=input.headers.map(v=>clean(v,80));
    const rows=input.rows.map(row=>{
        if(!Array.isArray(row)||row.length!==headers.length)throw Error("invalid_table_dimensions");
        return row.map(v=>clean(v,240));
    });
    if(Buffer.byteLength(JSON.stringify({title,headers,rows}),"utf8")>MAX_BYTES)throw Error("table_size_limit");
    return {title,headers,rows};
}
function buildTable(input){
    const t=validateTable(input);
    return {richResponseMessage:{messageType:1,submessages:[
        {messageType:2,messageText:t.title},
        {messageType:4,tableMetadata:{rows:[{items:t.headers,isHeading:true},...t.rows.map(items=>({items,isHeading:false}))]}}
    ]}};
}
function verifyTable(content,input,codec){
    const expected=buildTable(input).richResponseMessage;
    const decoded=codec.decode(codec.encode(codec.fromObject(content)).finish());
    const actual=decoded.richResponseMessage;
    if(actual?.messageType!==1||actual.submessages?.length!==2||actual.submessages[0].messageType!==2||actual.submessages[0].messageText!==expected.submessages[0].messageText||actual.submessages[1].messageType!==4)throw Error("table_codec_unavailable");
    const want=expected.submessages[1].tableMetadata.rows,got=actual.submessages[1].tableMetadata?.rows;
    if(!got||got.length!==want.length)throw Error("table_codec_unavailable");
    for(let i=0;i<want.length;i++){
        if(Boolean(got[i].isHeading)!==want[i].isHeading||JSON.stringify(got[i].items)!==JSON.stringify(want[i].items))throw Error("table_codec_unavailable");
    }
    return decoded;
}
// Candidate format for offline testing against the official v7 schema.
// No session, no relay, no editing, no feature enablement.
function buildNativeTableCandidate(input,codec){
    const t=validateTable(input);
    const content={botForwardedMessage:{message:{richResponseMessage:{messageType:1,submessages:[
        {messageType:4,tableMetadata:{title:t.title,rows:[{items:t.headers,isHeading:true},...t.rows.map(items=>({items,isHeading:false}))]}}
    ]}}}};
    const decoded=codec.decode(codec.encode(codec.fromObject(content)).finish());
    const rich=decoded.botForwardedMessage?.message?.richResponseMessage;
    const table=rich?.submessages?.[0]?.tableMetadata;
    if(rich?.messageType!==1||rich.submessages.length!==1||rich.submessages[0].messageType!==4||table?.title!==t.title||table.rows?.length!==t.rows.length+1)throw Error("native_table_codec_unavailable");
    for(let i=0;i<table.rows.length;i++){
        const row=table.rows[i],expected=i===0?t.headers:t.rows[i-1];
        if(Boolean(row.isHeading)!==(i===0)||JSON.stringify(row.items)!==JSON.stringify(expected))throw Error("native_table_codec_unavailable");
    }
    return decoded;
}
function textFallback(input){
    const t=validateTable(input);
    return t.title+"\n\n"+t.headers.join(" | ")+"\n"+t.rows.map(row=>row.join(" | ")).join("\n");
}
// A successful protobuf round trip is not proof of client support.
// Until a reviewed transport is available, never replace readable text with
// an unverified rich edit. Keep the schema builder for future transport tests.
async function sendRichTable(ctx,input,{log=code=>console.warn("[rich:table]",code),getPilot=()=>require("./gitplogTablePilot").pilot}={}){
    const spec=validateTable(input);
    if(typeof ctx?.chat!=="string"||typeof ctx.sock?.sendMessage!=="function")throw Error("table_runtime_unavailable");
    // A bound, authorized Gitplog public submission is attempted at most once.
    // Fallback is allowed only before submission, not after an uncertain send.
    const submit=getPilot().prepareReport(ctx,spec);
    if(submit){
        await submit();
        log("native_submitted_unverified");
        return {format:"native",status:"submitted_unverified"};
    }
    await ctx.sock.sendMessage(ctx.chat,{text:textFallback(spec)},{quoted:ctx.message});
    log("native_transport_not_validated");
    return {format:"text"};
}
module.exports={validateTable,buildTable,verifyTable,buildNativeTableCandidate,textFallback,sendRichTable};
