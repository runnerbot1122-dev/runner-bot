"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createSearchTracks}=require("../src/utils/btchMedia");
const id="abcdefghijk",video={videoId:id,title:"Synthetic metadata",author:{name:"Fixture"},seconds:1,thumbnail:"https://example.invalid/fixture.jpg"};
test("locked metadata search and BTCH imports expose the expected functions",()=>{
 assert.equal(typeof require("yt-search"),"function");
 assert.equal(typeof require("btch-downloader").youtube,"function");
});
test("metadata search preserves the result order and maps the existing track contract",async()=>{
 const search=createSearchTracks(async query=>{assert.equal(query,"fixture");return {videos:[video,{...video,videoId:"12345678901"}]};});
 const tracks=await search("fixture");
 assert.equal(tracks.length,2);
 assert.deepEqual(tracks[0],{videoId:id,title:"Synthetic metadata",artist:"Fixture",link:"https://www.youtube.com/watch?v="+id,duration_ms:1000,thumbnailUrl:video.thumbnail});
});
test("direct metadata lookup uses the video id rather than a keyword search",async()=>{
 const search=createSearchTracks(async query=>{assert.deepEqual(query,{videoId:id});return video;});
 assert.equal((await search("https://youtu.be/"+id))[0].videoId,id);
});
test("metadata query failure preserves the sanitized error contract",async()=>{
 const search=createSearchTracks(async()=>{throw Error("private fixture");});
 await assert.rejects(search("fixture"),{code:"PLAY_SEARCH_FAILED",message:"PLAY_SEARCH_FAILED"});
 await assert.rejects(search(""),{code:"PLAY_QUERY_TOO_LONG"});
});
