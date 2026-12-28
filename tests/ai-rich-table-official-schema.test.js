"use strict";
// Offline schema compatibility only: no socket, no fork install, no session.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {createHash}=require("node:crypto");
const protobuf=require("protobufjs");
const sdk=require("gitplog");
const {proto}=sdk;
const {sdkVersion}=require("../src/utils/aiPollSdkVersion");
const {buildTable}=require("../src/utils/aiRichTable");
const path=process.env.AI_OFFICIAL_BAILEYS_SCHEMA;
const spec={title:"Informações",headers:["Configuração","Valor"],rows:[["Estado","Online"],["Total",0]]};
test("independent official schema verifies exact envelope and title contract by installed version",{skip:!path},()=>{
    const bytes=fs.readFileSync(path);
    assert.ok(bytes.length<2*1024*1024);
    const hash=createHash("sha1").update("blob "+bytes.length+"\0").update(bytes).digest("hex");
    assert.equal(hash,"3cac64890ae71ed98af8897629de39dff447be51");
    const modern=protobuf.parse(bytes.toString("utf8"),{keepCase:true}).root.lookupType("proto.Message");
    const legacy=proto.Message;
    const old=buildTable(spec);
    const decoded=modern.decode(legacy.encode(legacy.fromObject(old)).finish());
    assert.equal(decoded.richResponseMessage.submessages[1].messageType,4);
    assert.deepEqual(decoded.richResponseMessage.submessages[1].tableMetadata.rows[0].items,spec.headers);
    assert.deepEqual(decoded.richResponseMessage.submessages[1].tableMetadata.rows[2].items,["Total","0"]);
    // Synthetic wire data only, never sent to a WhatsApp account.
    const example={botForwardedMessage:{message:{richResponseMessage:{messageType:1,submessages:[{messageType:4,tableMetadata:{title:spec.title,rows:[{items:spec.headers,isHeading:true},{items:["Total","0"],isHeading:false}]}}]}}}};
    assert.equal(modern.verify(example),null);
    const modernBytes=modern.encode(modern.create(example)).finish();
    const parsed=modern.decode(modernBytes);
    assert.equal(parsed.botForwardedMessage.message.richResponseMessage.submessages[0].tableMetadata.title,spec.title);
    const oldRoundTrip=modern.decode(legacy.encode(legacy.decode(modernBytes)).finish());
    const version=sdkVersion(sdk);
    // Gitplog 1.1.1 implements the reviewed native envelope and title.
    // The independently pinned official decoder must still verify both fields.
    const native=["7.2.1","1.1.1"].includes(version);
    if(native)assert.deepEqual(modern.toObject(oldRoundTrip),modern.toObject(parsed));
    else assert.equal(oldRoundTrip.botForwardedMessage,null);
    const titled={richResponseMessage:{messageType:1,submessages:[{messageType:4,tableMetadata:{title:spec.title,rows:[{items:spec.headers,isHeading:true}]}}]}};
    const roundTrip=modern.decode(legacy.encode(legacy.decode(modern.encode(modern.create(titled)).finish())).finish());
    const table=roundTrip.richResponseMessage.submessages[0].tableMetadata;
    assert.equal(Object.hasOwn(table,"title"),native);
    if(native)assert.equal(table.title,spec.title);
    console.log("Official schema compatibility verified; runtime/client render not tested.");
});
