"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {proto}=require("@whiskeysockets/baileys");
const {validateCarousel,renderArt,buildCarousel,verifyCarousel,sendRichCarousel}=require("../src/utils/aiRichCarousel");
const {CAROUSEL,createRichMenu,recognizesCarousel,parseAction}=require("../src/utils/aiRichMenu");
const token="c".repeat(32);
function ctx(chat="123-456@g.us",sender="333@s.whatsapp.net",sessionId="a"){
    const sent=[];
    return {chat,sender,sessionId,isOwner:true,isGroup:true,naturalOwnerVerified:true,text:"carrossel da IA",message:{key:{id:"fixture",fromMe:false,remoteJid:chat,participant:sender}},sock:{user:{id:"555@s.whatsapp.net"},sendMessage:async(...args)=>sent.push(args)},sent};
}
function fixtureMedia(asset){return {imageMessage:{url:"https://example.invalid/"+asset,directPath:"/"+asset}};}
test("carousel preserves each distinct image, description and native callback through Baileys protobuf",()=>{
    const spec=validateCarousel(CAROUSEL);
    const decoded=verifyCarousel(buildCarousel(spec,token,spec.cards.map(c=>fixtureMedia(c.asset)),proto),proto.Message);
    const cards=decoded.interactiveMessage.carouselMessage.cards;
    assert.equal(cards.length,5);
    cards.forEach((card,i)=>{
        assert.equal(card.header.imageMessage.url,"https://example.invalid/"+spec.cards[i].asset);
        assert.equal(card.body.text,spec.cards[i].text);
        const button=card.nativeFlowMessage.buttons[0];
        assert.equal(button.name,"quick_reply");
        assert.deepEqual(parseAction(JSON.parse(button.buttonParamsJson).id),{token,action:spec.cards[i].asset});
    });
});
test("carousel rejects arbitrary assets, duplicate IDs, oversized sets and mismatched actions",()=>{
    const card=CAROUSEL.cards[0];
    for(const invalid of [
        {...CAROUSEL,cards:[card]},
        {...CAROUSEL,cards:Array(6).fill(card)},
        {...CAROUSEL,cards:[card,card]},
        {...CAROUSEL,cards:[{...card,asset:"https://example.invalid/file"},CAROUSEL.cards[1]]},
        {...CAROUSEL,cards:[{...card,button:{id:"deploy",label:"Executar"}},CAROUSEL.cards[1]]},
        {...CAROUSEL,cards:[{...card,text:"x".repeat(251)},CAROUSEL.cards[1]]},
        {...CAROUSEL,cards:[{...card,path:"/tmp/test"},CAROUSEL.cards[1]]}
    ])assert.throws(()=>validateCarousel(invalid),/invalid_carousel/);
});
test("local carousel artwork produces distinct bounded JPEG files",async()=>{
    const {createHash}=require("node:crypto");
    const hashes=new Set();
    for(const card of CAROUSEL.cards){
        const bytes=await renderArt(card.asset);
        assert.ok(bytes.length<=256*1024);
        assert.equal(bytes.subarray(0,2).toString("hex"),"ffd8");
        const meta=await require("sharp")(bytes).metadata();
        assert.equal(meta.width,720);assert.equal(meta.height,405);
        hashes.add(createHash("sha256").update(bytes).digest("hex"));
    }
    assert.equal(hashes.size,5);
});
test("carousel delivery uses one relay after sequential image preparation",async()=>{
    const owner=ctx(),prepared=[],relays=[];
    owner.sock.relayMessage=async(...args)=>relays.push(args);
    await sendRichCarousel(owner,CAROUSEL,{richToken:token,prepareMedia:async(bytes,asset)=>{
        assert.ok(Buffer.isBuffer(bytes));prepared.push(asset);return fixtureMedia(asset);
    }});
    assert.deepEqual(prepared,CAROUSEL.cards.map(c=>c.asset));
    assert.equal(relays.length,1);
    assert.equal(relays[0][0],owner.chat);
    assert.equal(relays[0][1].interactiveMessage.carouselMessage.cards.length,5);
    assert.ok(relays[0][2].additionalNodes.some(n=>n.tag==="biz"));
});
test("carousel selection uses existing scoped one-use navigation; errors fall back locally",async()=>{
    const owner=ctx(),events=[];
    const menu=createRichMenu({getSettings:()=>({mode:"owner"}),sendCarousel:async(_c,input,opts)=>events.push({input,token:opts.richToken}),sendMenu:async(_c,input,opts)=>events.push({input,token:opts.richToken})});
    assert.equal(recognizesCarousel("Carrossel da IA!"),true);
    assert.equal(await menu.open(owner),true);
    assert.equal(events[0].input.cards.length,5);
    const id="rich_menu|"+events[0].token+"|pdf";
    assert.equal(await menu.select(ctx(owner.chat,"444@s.whatsapp.net"),id),false);
    assert.equal(await menu.select(owner,"rich_menu|"+events[0].token+"|back"),false);
    assert.equal(await menu.select(owner,id),true);
    assert.equal(await menu.select(owner,id),false);
    assert.match(events[1].input.text,/PDF/);
    assert.equal(await menu.select(owner,"rich_menu|"+events[1].token+"|back"),true);
    assert.equal(events[2].input.rows.length,5);
    const fallback=createRichMenu({getSettings:()=>({mode:"owner"}),sendCarousel:async()=>{throw Error("fixture");}});
    assert.equal(await fallback.open(owner),true);
    assert.match(owner.sent[0][1].text,/Documentos PDF/);
});
