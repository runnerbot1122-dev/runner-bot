"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {selectedPackage}=require("../src/utils/aiPollSdkVersion");
const {installCandidateCodec,prepareOfflineCandidatePoll}=require("../src/utils/aiPollCodecCandidate");
const {generateVerifiedPoll}=require("../src/utils/aiPollVerifiedMessage");
const sdk=require(selectedPackage()),chat="123@s.whatsapp.net",user="456@s.whatsapp.net";
test("verified poll generation retains exact original canonical bytes",async()=>{
 const restore=installCandidateCodec(sdk,{offline:true});
 try{
  const p=await prepareOfflineCandidatePoll({name:"Synthetic",values:["A","B"],selectableCount:1,hideVoter:true,canAddOption:false},{baileys:sdk});
  const m=generateVerifiedPoll(sdk,chat,p,user);
  assert.deepEqual(Buffer.from(sdk.proto.Message.encode(m.message).finish()),p.bytes);
  assert.equal(m.key.remoteJid,chat);
  const altered={...sdk,generateWAMessageFromContent(jid,body,opts){
   const m=sdk.generateWAMessageFromContent(jid,body,opts);
   m.message[p.envelope].name="Changed";
   return m;
  }};
  assert.throws(()=>generateVerifiedPoll(altered,chat,p,user),/message_changed/);
  const wrongSecret={...sdk,generateWAMessageFromContent(jid,body,opts){
   const m=sdk.generateWAMessageFromContent(jid,body,opts);
   m.message.messageContextInfo.messageSecret=Buffer.alloc(32,9);
   return m;
  }};
  assert.throws(()=>generateVerifiedPoll(wrongSecret,chat,p,user),/message_changed/);
 }finally{restore();}
});
