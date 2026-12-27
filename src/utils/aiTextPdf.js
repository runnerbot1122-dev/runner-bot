"use strict";
// Minimal text-only PDF 1.4 writer. No markup interpretation, external assets,
// filesystem writes, executable actions or model-supplied PDF syntax.
const MAX_TEXT=12000, COLS=76, LINES=46;
const EXTRA="€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";
const CODES=[128,130,131,132,133,134,135,136,137,138,139,140,142,145,146,147,148,149,150,151,152,153,154,155,156,158,159];
const map=new Map(Array.from(EXTRA,(ch,i)=>[ch,CODES[i]]));
function encode(text){
 const bytes=[];
 for(const ch of text){
  const n=ch.codePointAt(0);
  if(n>=32&&n<=126||n>=160&&n<=255)bytes.push(n);
  else if(map.has(ch))bytes.push(map.get(ch));
  else throw Object.assign(Error("pdf_unsupported_character"),{code:"pdf_unsupported_character"});
 }
 return Buffer.from(bytes).toString("hex").toUpperCase();
}
function linesFor(text){
 if(typeof text!=="string"||!text.trim()||text.length>MAX_TEXT)throw Error("pdf_invalid_text");
 const lines=[];
 for(let line of text.normalize("NFC").replace(/\r\n?/g,"\n").replace(/\t/g,"    ").split("\n")){
  while(line.length>COLS){
   const boundary=line.lastIndexOf(" ",COLS);
   const cut=boundary>COLS/2?boundary+1:COLS;
   lines.push(line.slice(0,cut));line=line.slice(cut);
  }
  lines.push(line);
 }
 // Limit pathological newline-heavy inputs before allocating pages.
 if(lines.length>920)throw Object.assign(Error("pdf_page_limit"),{code:"pdf_page_limit"});
 return lines;
}
function renderPdf(text){
 const lines=linesFor(text),pages=[];
 for(let i=0;i<lines.length;i+=LINES)pages.push(lines.slice(i,i+LINES));
 const objects=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Count "+pages.length+" /Kids ["+pages.map((_,i)=>(4+i*2)+" 0 R").join(" ")+"] >>","<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>"];
 for(const [i,page] of pages.entries()){
  const stream=["BT","/F1 10 Tf","15 TL","48 784 Td",...page.flatMap((line,j)=>[...(j?["T*"]:[]),"<"+encode(line)+"> Tj"]),"ET","BT","/F1 9 Tf","48 36 Td","<"+encode("Página "+(i+1)+" / "+pages.length)+"> Tj","ET",""].join("\n");
  const pageId=4+i*2;
  objects.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents "+(pageId+1)+" 0 R >>");
  objects.push("<< /Length "+Buffer.byteLength(stream,"ascii")+" >>\nstream\n"+stream+"endstream");
 }
 const chunks=[Buffer.from("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n","latin1")],offsets=[0];
 let offset=chunks[0].length;
 for(const [i,body] of objects.entries()){
  offsets.push(offset);
  const chunk=Buffer.from((i+1)+" 0 obj\n"+body+"\nendobj\n","ascii");
  chunks.push(chunk);offset+=chunk.length;
 }
 chunks.push(Buffer.from("xref\n0 "+offsets.length+"\n0000000000 65535 f \n"+offsets.slice(1).map(n=>String(n).padStart(10,"0")+" 00000 n \n").join("")+"trailer\n<< /Size "+offsets.length+" /Root 1 0 R >>\nstartxref\n"+offset+"\n%%EOF\n","ascii"));
 return Buffer.concat(chunks);
}
module.exports={renderPdf,linesFor};
