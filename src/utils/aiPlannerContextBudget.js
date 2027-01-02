"use strict";
// Budget only optional conversation history. The current request, system
// instructions and live command schemas are never compressed or rewritten.
const MAX_HISTORY_BYTES=10000,MAX_HISTORY_MESSAGES=6,MAX_MESSAGE_CHARS=2000;
function plannerHistory(messages,{expanded=false}={}){
 const prior=messages.slice(0,-1).filter(m=>m?.role!=="system");
 const entries=[];
 let omitted=0,remaining=(expanded?24000:MAX_HISTORY_BYTES)-2;
 // Keep a contiguous suffix of complete user/assistant turns. Never detach
 // an answer from its question or resurrect older context across a gap.
 let index=prior.length;
 while(index>=2&&entries.length<(expanded?12:MAX_HISTORY_MESSAGES)){
  const user=prior[index-2],assistant=prior[index-1];
  if(user?.role!=="user"||assistant?.role!=="assistant"||
     typeof user.content!=="string"||typeof assistant.content!=="string"||
     user.content.length>MAX_MESSAGE_CHARS||assistant.content.length>MAX_MESSAGE_CHARS)break;
  const pair=[{role:"user",content:user.content},{role:"assistant",content:assistant.content}];
  const bytes=Buffer.byteLength(JSON.stringify(pair),"utf8")-1;
  if(bytes>remaining)break;
  entries.unshift(...pair);
  remaining-=bytes;
  index-=2;
 }
 omitted=index;
 return {entries,omitted};
}
module.exports={plannerHistory,MAX_HISTORY_BYTES,MAX_HISTORY_MESSAGES};
