"use strict";
// Optional ordinary-image alternative, never a native rich-response message.
const {validateTable,textFallback}=require("./aiRichTable");
const MAX_HEIGHT=4096,MAX_BYTES=2*1024*1024;
const segmenter=new Intl.Segmenter("pt-BR",{granularity:"grapheme"});
function wrap(ctx,text,width){
    const out=[];
    let line="";
    for(const part of segmenter.segment(text)){
        const next=line+part.segment;
        if(ctx.measureText(next).width>width){
            if(!line)throw Error("table_image_layout_limit");
            out.push(line.trimEnd());
            line=part.segment.trimStart();
            if(ctx.measureText(line).width>width)throw Error("table_image_layout_limit");
        }else line=next;
    }
    if(line)out.push(line.trimEnd());
    return out.length?out:[""];
}
async function renderTableImage(input){
    const t=validateTable(input);
    const {createCanvas}=require("canvas");
    const columns=t.headers.length,width=columns<=2?1080:1440,pad=36,gap=18,lineHeight=34;
    const widths=columns===2?[Math.floor((width-2*pad)*0.42),Math.ceil((width-2*pad)*0.58)]:Array.from({length:columns},(_,i)=>Math.floor((width-2*pad)*(i+1)/columns)-Math.floor((width-2*pad)*i/columns));
    const measure=createCanvas(1,1).getContext("2d");
    measure.font="bold 40px sans-serif";
    const title=wrap(measure,t.title,width-2*pad);
    const titleHeight=title.length*50+70;
    const rows=[t.headers,...t.rows].map((row,index)=>{
        measure.font=(index===0?"bold ":"")+"26px sans-serif";
        const lines=Array.from(row,(v,i)=>wrap(measure,v,widths[i]-2*gap));
        return {lines,height:Math.max(58,Math.max(...lines.map(l=>l.length))*lineHeight+30)};
    });
    const height=titleHeight+rows.reduce((n,r)=>n+r.height,0)+pad;
    if(!Number.isFinite(height)||height>MAX_HEIGHT||width*height>6000000)throw Error("table_image_layout_limit");
    const canvas=createCanvas(width,height),ctx=canvas.getContext("2d");
    ctx.fillStyle="#101820";ctx.fillRect(0,0,width,height);
    ctx.fillStyle="#eef4f8";ctx.font="bold 40px sans-serif";ctx.textBaseline="top";
    title.forEach((line,i)=>ctx.fillText(line,pad,30+i*50));
    let y=titleHeight;
    for(let i=0;i<rows.length;i++){
        const row=rows[i];let x=pad;
        ctx.fillStyle=i===0?"#215d6b":i%2?"#1b2934":"#233541";
        ctx.fillRect(pad,y,width-2*pad,row.height);
        ctx.font=(i===0?"bold ":"")+"26px sans-serif";
        ctx.fillStyle="#f0f5f8";
        for(let c=0;c<columns;c++){
            row.lines[c].forEach((line,j)=>ctx.fillText(line,x+gap,y+15+j*lineHeight));
            x+=widths[c];
        }
        y+=row.height;
    }
    const bytes=canvas.toBuffer("image/png");
    if(!bytes.length||bytes.length>MAX_BYTES)throw Error("table_image_size_limit");
    return bytes;
}
async function sendTableImage(ctx,input,{render=renderTableImage,log=code=>console.warn("[table:image]",code)}={}){
    const t=validateTable(input);
    if(typeof ctx?.chat!=="string"||typeof ctx.sock?.sendMessage!=="function")throw Error("table_runtime_unavailable");
    let image;
    try{image=await render(t);if(!Buffer.isBuffer(image)||!image.length||image.length>MAX_BYTES)throw Error("table_image_size_limit");}
    catch{
        // Only fallback on local render failure, never retry an uncertain network send.
        await ctx.sock.sendMessage(ctx.chat,{text:textFallback(t)},{quoted:ctx.message});
        log("table_image_render_failed");
        return {format:"text"};
    }
    const plain=textFallback(t);
    const caption=Buffer.byteLength(plain,"utf8")<=1000?plain:t.title+" — tabela em imagem";
    await ctx.sock.sendMessage(ctx.chat,{image,caption},{quoted:ctx.message});
    return {format:"image"};
}
module.exports={renderTableImage,sendTableImage};
