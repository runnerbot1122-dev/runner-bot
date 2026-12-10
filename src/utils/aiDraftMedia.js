"use strict";
const fs=require("node:fs/promises");
const path=require("node:path");
const {validateMedia}=require("./aiCommandTest");
const ROOT=path.resolve(__dirname,"../../assets/menus");
const FIXTURES=Object.freeze({
    "menu-image":Object.freeze({name:"principal.jpg",max:2*1024*1024,magic:Buffer.from([0xff,0xd8,0xff])}),
    "menu-audio":Object.freeze({name:"audio-menu.ogg",max:4*1024*1024,magic:Buffer.from("OggS")})
});
async function readFixture(id){
    if(!Object.hasOwn(FIXTURES,id))throw Error("invalid_media");
    const entry=FIXTURES[id],file=path.join(ROOT,entry.name);
    if(await fs.realpath(file)!==file)throw Error("media_fixture_unavailable");
    const handle=await fs.open(file,require("node:fs").constants.O_RDONLY|require("node:fs").constants.O_NOFOLLOW);
    try{
        const stat=await handle.stat();
        if(!stat.isFile()||stat.size<entry.magic.length||stat.size>entry.max)throw Error("media_fixture_unavailable");
        const data=Buffer.alloc(stat.size);
        let offset=0;
        while(offset<data.length){
            const {bytesRead}=await handle.read(data,offset,data.length-offset,offset);
            if(!bytesRead)throw Error("media_fixture_unavailable");
            offset+=bytesRead;
        }
        const extra=Buffer.alloc(1);
        if((await handle.read(extra,0,1,offset)).bytesRead||!data.subarray(0,entry.magic.length).equals(entry.magic))throw Error("media_fixture_unavailable");
        return data;
    }finally{await handle.close();}
}
async function sendDraftMedia(ctx,input,{loadFixture=readFixture}={}){
    const media=validateMedia(input);
    if(typeof ctx?.chat!=="string"||typeof ctx.sock?.sendMessage!=="function")throw Error("media_runtime_unavailable");
    let content;
    if(media.kind==="document")content={document:Buffer.from(media.text,"utf8"),mimetype:"text/plain",fileName:media.fileName};
    else if(media.kind==="image")content={image:await loadFixture(media.fixture),caption:media.caption,mimetype:"image/jpeg"};
    else content={audio:await loadFixture(media.fixture),mimetype:"audio/ogg; codecs=opus",ptt:false};
    await ctx.sock.sendMessage(ctx.chat,content);
}
module.exports={sendDraftMedia,readFixture};
