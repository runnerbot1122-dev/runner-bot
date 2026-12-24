"use strict";
const fs=require("node:fs/promises");
const path=require("node:path");
const {validateMedia}=require("./aiCommandTest");
const ROOT=path.resolve(__dirname,"../../assets/menus");
function isMp3(data){
    if(!Buffer.isBuffer(data)||data.length<4)return false;
    let at=0;
    if(data.subarray(0,3).toString("ascii")==="ID3"){
        if(data.length<10||![2,3,4].includes(data[3])||data.subarray(6,10).some(b=>b&128))return false;
        at=10+data.subarray(6,10).reduce((n,b)=>n*128+b,0)+(data[3]===4&&(data[5]&16)?10:0);
    }
    return at+4<=data.length&&data[at]===255&&(data[at+1]&224)===224&&(data[at+1]&24)!==8&&(data[at+1]&6)===2&&![0,15].includes(data[at+2]>>4)&&(data[at+2]&12)!==12;
}
const FIXTURES=Object.freeze({
    "menu-image":Object.freeze({name:"principal.jpg",max:2*1024*1024,check:b=>b.length>=3&&b.subarray(0,3).equals(Buffer.from([255,216,255]))}),
    // The legacy .ogg asset actually contains MPEG Layer III frames.
    "menu-audio":Object.freeze({name:"audio-menu.ogg",max:4*1024*1024,check:isMp3}),
    "menu-video":Object.freeze({name:"animacoes/menuia.mp4",max:2*1024*1024,check:b=>b.length>=16&&b.subarray(4,8).toString("ascii")==="ftyp"&&b.readUInt32BE(0)>=16&&b.readUInt32BE(0)<=b.length})
});
async function readFixture(id){
    if(!Object.hasOwn(FIXTURES,id))throw Error("invalid_media");
    const entry=FIXTURES[id],file=path.join(ROOT,entry.name);
    if(await fs.realpath(file)!==file)throw Error("media_fixture_unavailable");
    const handle=await fs.open(file,require("node:fs").constants.O_RDONLY|require("node:fs").constants.O_NOFOLLOW);
    try{
        const stat=await handle.stat();
        if(!stat.isFile()||stat.size<4||stat.size>entry.max)throw Error("media_fixture_unavailable");
        const data=Buffer.alloc(stat.size);
        let offset=0;
        while(offset<data.length){
            const {bytesRead}=await handle.read(data,offset,data.length-offset,offset);
            if(!bytesRead)throw Error("media_fixture_unavailable");
            offset+=bytesRead;
        }
        const extra=Buffer.alloc(1);
        if((await handle.read(extra,0,1,offset)).bytesRead||!entry.check(data))throw Error("media_fixture_unavailable");
        return data;
    }finally{await handle.close();}
}
async function makeSticker(buffer){
    const sharp=require("sharp");
    const sticker=await sharp(buffer,{limitInputPixels:16000000}).rotate().resize(512,512,{fit:"contain",background:{r:0,g:0,b:0,alpha:0}}).webp({quality:72}).toBuffer();
    if(sticker.length>512*1024||sticker.subarray(0,4).toString()!=="RIFF"||sticker.subarray(8,12).toString()!=="WEBP")throw Error("media_fixture_unavailable");
    return sticker;
}
async function sendDraftMedia(ctx,input,{loadFixture=readFixture,renderSticker=makeSticker}={}){
    const media=validateMedia(input);
    if(typeof ctx?.chat!=="string"||typeof ctx.sock?.sendMessage!=="function")throw Error("media_runtime_unavailable");
    let content;
    if(media.kind==="document")content={document:Buffer.from(media.text,"utf8"),mimetype:"text/plain",fileName:media.fileName};
    else if(media.kind==="image")content={image:await loadFixture(media.fixture),caption:media.caption,mimetype:"image/jpeg"};
    else if(media.kind==="video")content={video:await loadFixture(media.fixture),mimetype:"video/mp4",caption:media.caption};
    else if(media.kind==="sticker")content={sticker:await renderSticker(await loadFixture(media.fixture))};
    else if(media.kind==="audio-document")content={document:await loadFixture(media.fixture),mimetype:"audio/mpeg",fileName:media.fileName};
    else content={audio:await loadFixture(media.fixture),mimetype:"audio/mpeg",ptt:false};
    await ctx.sock.sendMessage(ctx.chat,content);
}
module.exports={sendDraftMedia,readFixture,makeSticker,isMp3};
