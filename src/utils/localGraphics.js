"use strict";
// Original local graphics utilities. No external requests, no user-provided SVG,
// no filesystem input, no new dependency. Canvas is loaded only at render time.
const {getChannelContext,withChannel}=require("./responseChannelContext");
const MAX_IMAGE=2*1024*1024;
const MAX_ROWS=8;
const fmt=n=>new Intl.NumberFormat("pt-BR",{maximumFractionDigits:2}).format(n);
function invalid(){throw Object.assign(Error("invalid_input"),{code:"invalid_input"});}
function parseChart(input){
 if(typeof input!=="string"||input.length>400)invalid();
 const parts=input.split("|");
 if(parts.length<2||parts.length>MAX_ROWS)invalid();
 const seen=new Set();
 return parts.map(part=>{
  const m=part.trim().match(/^([\p{L}\p{N} ._-]{1,18})\s*=\s*(\d{1,7}(?:[.,]\d{1,2})?)$/u);
  if(!m)invalid();
  const label=m[1].trim(),value=Number(m[2].replace(",","."));
  if(!label||value>1000000||seen.has(label.toLocaleLowerCase("pt-BR")))invalid();
  seen.add(label.toLocaleLowerCase("pt-BR"));
  return {label,value};
 });
}
function hexColor(s){
 if(!/^#?[0-9a-f]{6}$/i.test(s))invalid();
 return "#"+s.replace(/^#/,"").toUpperCase();
}
function rgb(hex){return [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));}
function mix(hex,target,weight){
 return "#"+rgb(hex).map(v=>Math.round(v+(target-v)*weight).toString(16).padStart(2,"0")).join("").toUpperCase();
}
function parsePalette(input){
 if(typeof input!=="string"||input.length>100||!input.trim())invalid();
 const tokens=input.trim().split(/[\s,|]+/);
 if(tokens.length>6)invalid();
 const colors=tokens.map(hexColor);
 if(colors.length===1){
  const base=colors[0];
  return [mix(base,0,.55),mix(base,0,.25),base,mix(base,255,.35),mix(base,255,.7)];
 }
 return [...new Set(colors)];
}
function labelText(ctx,text,x,y,width){
 ctx.save();ctx.beginPath();ctx.rect(x,y-20,width,36);ctx.clip();
 ctx.fillText(text,x,y,width);ctx.restore();
}
function canvasFactory(width,height){return require("canvas").createCanvas(width,height);}
function encode(canvas){
 const bytes=canvas.toBuffer("image/png");
 if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>MAX_IMAGE)throw Error("graphics_output_limit");
 return bytes;
}
function renderChart(rows,create=canvasFactory){
 const width=960,height=150+rows.length*68,c=create(width,height),ctx=c.getContext("2d");
 ctx.fillStyle="#111827";ctx.fillRect(0,0,width,height);
 ctx.fillStyle="#F8FAFC";ctx.font="bold 36px sans-serif";ctx.fillText("Gráfico de barras",32,58);
 ctx.font="20px sans-serif";ctx.fillStyle="#A5B4C8";ctx.fillText("Dados informados no comando",32,94);
 const max=Math.max(1,...rows.map(r=>r.value)),start=245,barWidth=505;
 rows.forEach(({label,value},i)=>{
  const y=130+i*68;
  ctx.fillStyle="#E2E8F0";ctx.font="bold 23px sans-serif";labelText(ctx,label,32,y+25,195);
  ctx.fillStyle="#263449";ctx.fillRect(start,y,barWidth,37);
  ctx.fillStyle="#38BDF8";if(value>0)ctx.fillRect(start,y,barWidth*value/max,37);
  ctx.fillStyle="#F8FAFC";ctx.font="22px sans-serif";labelText(ctx,fmt(value),770,y+25,158);
 });
 return encode(c);
}
function renderPalette(colors,create=canvasFactory){
 const width=960,height=408,c=create(width,height),ctx=c.getContext("2d");
 ctx.fillStyle="#111827";ctx.fillRect(0,0,width,height);
 ctx.fillStyle="#F8FAFC";ctx.font="bold 36px sans-serif";ctx.fillText("Paleta de cores",32,58);
 ctx.font="20px sans-serif";ctx.fillStyle="#A5B4C8";ctx.fillText("HEX e RGB",32,94);
 const gap=8,w=(896-gap*(colors.length-1))/colors.length;
 colors.forEach((hex,i)=>{
  const x=32+i*(w+gap);
  ctx.fillStyle=hex;ctx.fillRect(x,124,w,184);
  ctx.fillStyle="#E2E8F0";ctx.font="bold 21px sans-serif";labelText(ctx,hex,x,344,w);
  ctx.font="16px sans-serif";ctx.fillStyle="#A5B4C8";labelText(ctx,rgb(hex).join(", "),x,374,w);
 });
 return encode(c);
}
const tools={
 chart:{parse:parseChart,render:renderChart,caption:rows=>"📊 *GRÁFICO*\n"+rows.map(r=>r.label+": "+fmt(r.value)).join("\n"),usage:p=>"Uso: "+p+"grafico Jan=10 | Fev=25 | Mar=18\nDe 2 a 8 valores não negativos."},
 palette:{parse:parsePalette,render:renderPalette,caption:colors=>"🎨 *PALETA*\n"+colors.map(hex=>hex+" — RGB "+rgb(hex).join(", ")).join("\n"),usage:p=>"Uso: "+p+"paleta #3498DB\nOu informe até 6 cores HEX, separadas por espaços."}
};
function createGraphicsExecutor({renderers={},log=()=>console.warn("[GRAPHICS] render_failed"),channel=getChannelContext}={}){
 let busy=false;
 return async (kind,ctx)=>{
  const t=tools[kind];
  if(!t||typeof ctx?.sock?.sendMessage!=="function")throw Error("graphics_runtime");
  const send=(payload,brand=false)=>ctx.sock.sendMessage(ctx.chat,brand?withChannel(payload,channel()):payload,{quoted:ctx.message});
  let data;
  try{data=t.parse((ctx.args||[]).join(" "));}
  catch{await send({text:t.usage(ctx.prefix||"7")});return {ok:false};}
  if(busy){await send({text:"Outra imagem está sendo gerada. Tente novamente."});return {ok:false};}
  busy=true;
  try{
   const caption=t.caption(data);
   let image;
   try{
    image=await (renderers[kind]||t.render)(data);
    if(!Buffer.isBuffer(image)||!image.length||image.length>MAX_IMAGE)throw Error("graphics_output_limit");
   }catch{log();await send({text:caption},true);return {ok:true,format:"text"};}
   // A send failure is not retried as text: delivery status may be uncertain.
   await send({image,caption},true);return {ok:true,format:"image"};
  }finally{busy=false;}
 };
}
module.exports={parseChart,parsePalette,renderChart,renderPalette,createGraphicsExecutor,executeGraphics:createGraphicsExecutor()};
