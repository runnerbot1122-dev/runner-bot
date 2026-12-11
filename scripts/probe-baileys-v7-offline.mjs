// Standalone offline probe. Run only in an isolated directory with a pinned
// official Baileys package. Never create a socket or load authentication state.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import * as sdk from "@whiskeysockets/baileys";
const manifest=JSON.parse(readFileSync(new URL("./node_modules/@whiskeysockets/baileys/package.json",import.meta.url),"utf8"));
assert.equal(manifest.version,"7.2.1");
const codec=sdk.proto.Message;
const roundTrip=message=>codec.decode(codec.encode(codec.fromObject(message)).finish());
const fixture={
    botForwardedMessage:{message:{richResponseMessage:{messageType:1,submessages:[
        {messageType:4,tableMetadata:{title:"Offline compatibility",rows:[
            {items:["Setting","Value"],isHeading:true},
            {items:["Total","0"],isHeading:false}
        ]}}
    ]}}}
};
function check(message){
    const table=message.botForwardedMessage?.message?.richResponseMessage?.submessages?.[0]?.tableMetadata;
    assert.equal(table?.title,"Offline compatibility");
    assert.deepEqual(table.rows.map(r=>r.items),[["Setting","Value"],["Total","0"]]);
    assert.equal(table.rows[0].isHeading,true);
    assert.equal(Boolean(table.rows[1].isHeading),false);
}
check(roundTrip(fixture));
const generated=sdk.generateWAMessageFromContent("10000000000@s.whatsapp.net",roundTrip(fixture),{
    userJid:"10000000001@s.whatsapp.net",messageId:"offline-table-fixture"
});
check(roundTrip(generated.message));
const padded=Buffer.from(sdk.encodeWAMessage(generated.message));
const padding=padded.at(-1);
assert.ok(padding>=1&&padding<=16&&padded.subarray(-padding).every(n=>n===padding));
check(codec.decode(padded.subarray(0,-padding)));
assert.equal(roundTrip({conversation:"ordinary text"}).conversation,"ordinary text");
const required=["makeWASocket","useMultiFileAuthState","generateWAMessageFromContent","generateWAMessageContent","prepareWAMessageMedia","downloadMediaMessage","jidNormalizedUser","getContentType","encodeWAMessage","updateMessageWithPollUpdate"];
const exports=Object.fromEntries(required.map(name=>[name,typeof sdk[name]]));
console.log(JSON.stringify({version:manifest.version,tableRoundTrip:true,messageGeneration:true,preEncryptionSerialization:true,exports,liveConnection:false},null,2));
assert.ok(required.every(name=>typeof sdk[name]==="function"),"SDK export compatibility requires review");

// Characterize the official poll codec without the legacy extension patch.
// The timestamp is a synthetic wire value; client-side expiry semantics are not inferred.
let pollCases=0;
for(const selectableCount of [0,1,2]){
    const generated=await sdk.generateWAMessageContent({poll:{name:"Offline poll",values:["A","B"],selectableCount}},{});
    const keys=Object.keys(generated).filter(k=>/^pollCreationMessage(?:V\d+)?$/.test(k)&&generated[k]);
    assert.equal(keys.length,1);
    const key=keys[0],base=roundTrip(generated),poll=base[key];
    assert.equal(poll.name,"Offline poll");
    assert.equal(poll.selectableOptionsCount,selectableCount);
    assert.deepEqual(poll.options.map(o=>o.optionName),["A","B"]);
    const before=Buffer.from(codec.encode(base).finish());
    for(const endTime of [undefined,1893456000000]){
        for(const hideParticipantName of [undefined,true,false]){
            for(const allowAddOption of [undefined,true,false]){
                const ext={...(endTime===undefined?{}:{endTime}),...(hideParticipantName===undefined?{}:{hideParticipantName}),...(allowAddOption===undefined?{}:{allowAddOption})};
                const result=roundTrip({...base,[key]:{...poll,...ext}});
                const p=result[key];
                for(const field of ["endTime","hideParticipantName","allowAddOption"]){
                    assert.equal(Object.hasOwn(p,field),Object.hasOwn(ext,field),field);
                    if(Object.hasOwn(ext,field))assert.equal(field==="endTime"?String(p[field]):p[field],field==="endTime"?String(ext[field]):ext[field]);
                }
                assert.equal(p.name,poll.name);
                assert.equal(p.selectableOptionsCount,selectableCount);
                assert.deepEqual(p.options.map(o=>o.optionName),["A","B"]);
                const ordinary=codec.toObject(result);
                for(const field of Object.keys(ext))delete ordinary[key][field];
                assert.ok(Buffer.from(codec.encode(codec.fromObject(ordinary)).finish()).equals(before));
                pollCases++;
            }
        }
    }
}
assert.equal(pollCases,54);
console.log(JSON.stringify({officialPollCodecCases:pollCases,legacyPatchApplied:false,liveConnection:false}));
