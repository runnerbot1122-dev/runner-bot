"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {BUTTONS,buildContent,createGitplogMenuAdapter}=require("../packages/runner-baileys/gitplog-menu");
const {sendMenuCard,localThumbnail}=require("../src/utils/gitplogMenuCard");
const {proto}=require("gitplog");
const sharp=require("sharp");
const jpeg=()=>sharp({create:{width:40,height:30,channels:3,background:"#112233"}}).jpeg().toBuffer();
const input=async()=>({title:"Bot Alpha • Online",subtitle:"Categorias",text:"Menu",thumbnail:await jpeg()});
test("location-header menu preserves thumbnail, title, subtitle and real registered button ids",async()=>{
 const data=await input(),wire=buildContent(data,proto),decoded=proto.Message.decode(proto.Message.encode(proto.Message.fromObject(wire)).finish()).buttonsMessage;
 assert.equal(decoded.locationMessage.name,data.title);
 assert.equal(decoded.locationMessage.address,data.subtitle);
 assert.deepEqual(Buffer.from(decoded.locationMessage.jpegThumbnail),data.thumbnail);
 assert.deepEqual(decoded.buttons.map(b=>b.buttonId),BUTTONS.map(b=>b.id));
 assert.equal(decoded.locationMessage.degreesLatitude,0);assert.equal(decoded.locationMessage.degreesLongitude,0);
});
test("real menu thumbnail is generated from the existing artwork with bounded JPEG dimensions",async()=>{
 const thumb=await localThumbnail(),meta=await sharp(thumb).metadata();
 assert.equal(meta.format,"jpeg");assert.ok(meta.width<=192&&meta.height<=192);assert.ok(thumb.length<=65536);
});
test("actual Gitplog helper is invoked once with fixed local actions, only when verified",async()=>{
 const calls=[],socket={async sendLocationButtonCard(...args){calls.push(args);return {key:{id:"fixture"}};}};
 assert.equal(createGitplogMenuAdapter(socket).available,false);
 await assert.rejects(createGitplogMenuAdapter(socket).send("123@g.us",await input()),/unavailable/);
 const adapter=createGitplogMenuAdapter(socket,{verified:true});
 const data=await input();await adapter.send("123@g.us",{...data,buttons:[{id:"eval",text:"bad"}]});
 assert.equal(calls.length,1);assert.deepEqual(calls[0][1].buttons,BUTTONS);
 await assert.rejects(adapter.send("123@g.us",{...data,thumbnail:Buffer.from("invalid")}),/invalid/);
 assert.equal(calls.length,1);
});
test("official menu card sends one actual encoded message and does not retry uncertain relay",async()=>{
 const calls=[],sdk={proto,generateWAMessageFromContent:(chat,content)=>({key:{id:"menu1",remoteJid:chat,fromMe:true},message:content})};
 const ctx={chat:"123@g.us",sock:{user:{id:"123@s.whatsapp.net"},relayMessage:async(...args)=>calls.push(args)}};
 const result=await sendMenuCard(ctx,{sdk,thumbnail:jpeg,botName:()=>"Bot Alpha"});
 assert.equal(result.key.id,"menu1");assert.equal(calls.length,1);assert.equal(calls[0][1].buttonsMessage.locationMessage.name,"Bot Alpha • Online");
 ctx.sock.relayMessage=async()=>{calls.push("uncertain");throw Error("fixture");};
 await assert.rejects(sendMenuCard(ctx,{sdk,thumbnail:jpeg,botName:()=>"Bot Alpha"}),{code:"ai_reply_submission_uncertain"});
 assert.equal(calls.length,2);
});
test("existing main menu remains default and its card variant routes to registered categories",()=>{
 const fs=require("node:fs"),path=require("node:path");
 const root=path.resolve(__dirname,".."),source=fs.readFileSync(path.join(root,"src/core/handler.js"),"utf8");
 const menu=fs.readFileSync(path.join(root,"src/commands/menu/menu.js"),"utf8");
 assert.match(menu,/sendMenuPrincipal/);assert.match(menu,/sendMenuCard/);
 for(const {id} of BUTTONS){assert.ok(source.includes('"'+id+'"'));assert.ok(fs.existsSync(path.join(root,"src/commands/menu",id+".js")));}
});

test("native menu binding verifies factory and connected lifecycle",async()=>{
 const {createMenuBindings}=require("../src/utils/gitplogMenuCard");
 const sdk=require("gitplog"),factory=sdk.default||sdk.makeWASocket;
 const bindings=createMenuBindings(),calls=[];
 const socket={sendLocationButtonCard:async(...args)=>{calls.push(args);return {key:{id:"native"}};}};
 assert.equal(bindings.bind({socket,factory:()=>{}}),null);
 const binding=bindings.bind({socket,factory});assert.ok(binding);
 const ctx={chat:"123@g.us",sock:socket};
 await assert.rejects(sendMenuCard(ctx,{bindings,thumbnail:jpeg}),/unavailable/);
 binding.open();
 const result=await sendMenuCard(ctx,{bindings,thumbnail:jpeg,botName:()=>"Bot Alpha"});
 assert.equal(result.key.id,"native");assert.equal(calls.length,1);
 assert.deepEqual(calls[0][1].buttons,BUTTONS);
 binding.close();binding.open();
 await assert.rejects(sendMenuCard(ctx,{bindings,thumbnail:jpeg}),/unavailable/);
 assert.equal(calls.length,1);
});

test("image card uses actual Gitplog media preparation and codec, not a map thumbnail",async()=>{
 const {sendImageMenuCard,localMenuArtwork}=require("../src/utils/gitplogMenuCard");
 const sdk=require("gitplog"),calls=[],uploads=[];
 const art=await localMenuArtwork();
 const socket={user:{id:"123@s.whatsapp.net"},sendLocationButtonCard:async()=>assert.fail("location helper not expected"),waUploadToServer:async(stream,options)=>{uploads.push(options);for await(const chunk of stream){}return {mediaUrl:"https://example.invalid/image",directPath:"/fixture/image"};},relayMessage:async(...args)=>calls.push(args)};
 const {createMenuBindings}=require("../src/utils/gitplogMenuCard");
 const bindings=createMenuBindings(),binding=bindings.bind({socket,factory:sdk.default||sdk.makeWASocket});assert.ok(binding);binding.open();
 const result=await sendImageMenuCard({chat:"123@g.us",sock:socket},{sdk,bindings,botName:()=>"Bot Alpha",artwork:async()=>art});
 const wire=result.message.buttonsMessage;
 assert.ok(wire.imageMessage);assert.ok(!wire.locationMessage);assert.equal(wire.headerType,proto.Message.ButtonsMessage.HeaderType.IMAGE);
 assert.match(wire.contentText,/Bot Alpha • Online/);assert.match(wire.contentText,/Selecione uma categoria/);
 assert.deepEqual(wire.buttons.map(b=>b.buttonId),BUTTONS.map(b=>b.id));
 assert.equal(uploads.length,1);assert.equal(calls.length,1);
 binding.close();await assert.rejects(sendImageMenuCard({chat:"123@g.us",sock:socket},{sdk,bindings}),/unavailable/);
});

test("reference-style quick card uses real uploaded image, header title/subtitle and exactly two fixed callbacks",async()=>{
 const {sendQuickMenuCard,createMenuBindings}=require("../src/utils/gitplogMenuCard");
 const sdk=require("gitplog"),calls=[],uploads=[];
 const socket={user:{id:"123@s.whatsapp.net"},sendLocationButtonCard:async()=>assert.fail("must not send location"),waUploadToServer:async(stream,options)=>{uploads.push(options);for await(const chunk of stream){}return {mediaUrl:"https://example.invalid/image",directPath:"/fixture/image"};},relayMessage:async(...args)=>calls.push(args)};
 const bindings=createMenuBindings(),binding=bindings.bind({socket,factory:sdk.default||sdk.makeWASocket});assert.ok(binding);binding.open();
 const ctx={chat:"123@g.us",sock:socket};
 const result=await sendQuickMenuCard(ctx,{sdk,bindings,botName:()=>"Bot Alpha",artwork:jpeg,thumbnail:jpeg});
 const card=result.message.interactiveMessage;
 assert.equal(card.header.title,"Bot Alpha • Online");assert.equal(card.header.subtitle,"Selecione uma categoria");
 assert.ok(card.header.imageMessage);assert.ok(!card.header.locationMessage);
 assert.deepEqual(card.nativeFlowMessage.buttons.map(b=>JSON.parse(b.buttonParamsJson)),[{id:"menudono",display_text:"Dev"},{id:"menuprincipal",display_text:"Lista"}]);
 assert.equal(uploads.length,1);assert.equal(calls.length,1);assert.ok(calls[0][2].additionalNodes.length);
 socket.relayMessage=async()=>{throw Error("uncertain");};
 await assert.rejects(sendQuickMenuCard(ctx,{sdk,bindings,artwork:jpeg,thumbnail:jpeg}),{code:"ai_reply_submission_uncertain"});
});
