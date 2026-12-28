"use strict";
// Isolated poll experiments only. Preserve the exact reviewed payload rather
// than accepting SDK-generated changes to options, flags or message secret.
const {sdkVersion}=require("./aiPollSdkVersion");
function generateVerifiedPoll(sdk,chat,prepared,userJid){
 const codec=sdk.proto.Message,expected=Buffer.from(prepared.bytes);
 const source=codec.decode(expected);
 const message=sdk.generateWAMessageFromContent(chat,source,{userJid});
 if(message?.key?.remoteJid!==chat||message.key.fromMe!==true||typeof message.key.id!=="string"||!message.key.id||!message.message)throw Error("message_changed");
 const generated=Buffer.from(codec.encode(message.message).finish());
 if(!generated.equals(expected)){
  if(sdkVersion(sdk)!=="1.1.1")throw Error("message_changed");
  // Gitplog may decorate generated messages with context metadata. Compare
  // the full payload after allowing only additional context fields, and
  // submit/store the original canonical payload, not the decorated one.
  const actual=codec.decode(generated),original=codec.decode(expected);
  const before=original.messageContextInfo,after=actual.messageContextInfo;
  if(!before||!after)throw Error("message_changed");
  for(const k of Object.keys(before)){
   if(!Object.hasOwn(after,k))throw Error("message_changed");
  }
  for(const k of Object.keys(after))if(!Object.hasOwn(before,k))delete after[k];
  if(!Buffer.from(codec.encode(actual).finish()).equals(expected))throw Error("message_changed");
  message.message=codec.decode(expected);
 }
 if(!Buffer.from(codec.encode(message.message).finish()).equals(expected))throw Error("message_changed");
 return message;
}
module.exports={generateVerifiedPoll};
