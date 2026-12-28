"use strict";
// Centralized, ordinary-message context only. No message-store lookup,
// recursive wrapper recovery, or access to expired or view-once payloads.
function ordinary(value){
 return !!value&&typeof value==="object"&&!Array.isArray(value)&&!value.ephemeralMessage&&!value.viewOnceMessage&&!value.viewOnceMessageV2&&!value.viewOnceMessageV2Extension;
}
function contextNode(message,{textOnly=false}={}){
 if(!ordinary(message))return null;
 const inner=message.documentWithCaptionMessage?.message;
 if(message.documentWithCaptionMessage&&!ordinary(inner))return null;
 const nodes=[
  message.extendedTextMessage,message.audioMessage,
  ...(!textOnly?[message.imageMessage,message.videoMessage,message.documentMessage,inner?.documentMessage]:[])
 ].filter(Boolean);
 if(nodes.length!==1)return null;
 const node=nodes[0],info=node.contextInfo;
 if(node.viewOnce===true||!info||typeof info!=="object"||info.expiration||info.ephemeralSettingTimestamp)return null;
 return info;
}
module.exports={ordinary,contextNode};
