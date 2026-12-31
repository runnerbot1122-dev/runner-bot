"use strict";
// Contract boundary for approved assets. No network, SDK imports, automatic
// fallback, or use of untrusted download URLs. Operators supply an approved
// catalog and an independently authorized file reader.
const ID=/^[a-zA-Z0-9_-]{1,80}$/;
const MAX=12*1024*1024;
const fail=code=>Object.assign(Error(code),{code});
const text=(value,max)=>typeof value==="string"?value.replace(/[\x00-\x1f\x7f]/g," ").trim().slice(0,max):"";
function normalizeBtchMetadata(result){
 if(result?.status!==true)throw fail("PLAY_PROVIDER_REFUSED");
 const title=text(result.title,200);
 if(!title)throw fail("PLAY_SEARCH_FAILED");
 return {title,artist:text(result.author,120)||"Autor não informado"};
}
function createApprovedMedia({catalog,readApprovedAudio}={}){
 if(!Array.isArray(catalog)||typeof readApprovedAudio!=="function")throw fail("PLAY_API_CONFIG_INVALID");
 const tracks=new Map();
 for(const item of catalog){
  if(!ID.test(item?.id||"")||tracks.has(item.id)||item.downloadAndRedistribute!==true||
     !Number.isInteger(item.duration_ms)||item.duration_ms<1||item.duration_ms>600000)throw fail("PLAY_API_CONFIG_INVALID");
  const meta=normalizeBtchMetadata(item.metadata);
  tracks.set(item.id,{...meta,videoId:item.id,link:"approved-media:"+item.id,videoLink:null,externalLink:null,duration_ms:item.duration_ms});
 }
 async function searchTracks(query){
  const q=text(query,201).toLowerCase();
  if(!q||q.length>200)throw fail("PLAY_QUERY_TOO_LONG");
  return [...tracks.values()].filter(t=>t.videoId.toLowerCase()===q||t.title.toLowerCase().includes(q)||t.artist.toLowerCase().includes(q)).slice(0,20).map(t=>({...t}));
 }
 async function downloadTrack(link){
  const id=typeof link==="string"&&link.startsWith("approved-media:")?link.slice(15):"";
  const track=tracks.get(id);
  if(!track)throw fail("PLAY_INVALID_VIDEO");
  const buffer=await readApprovedAudio(id);
  if(!Buffer.isBuffer(buffer)||buffer.length<4||buffer.length>MAX||buffer.subarray(0,4).toString()!=="OggS")throw fail("PLAY_MP3_INVALID");
  return {...track,buffer,format:"ogg",mimetype:"audio/ogg; codecs=opus",fileName:id+".ogg"};
 }
 return {searchTracks,downloadTrack};
}
module.exports={normalizeBtchMetadata,createApprovedMedia};
