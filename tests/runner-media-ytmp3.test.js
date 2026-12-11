"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {execFile}=require("node:child_process");
const {promisify}=require("node:util");
const {mkdtemp,readFile,rm,symlink}=require("node:fs/promises");
const {tmpdir}=require("node:os");
const {join}=require("node:path");
const {isExternalAudioEnabled,isAuthorizedExternal,readExternalMp3,normalizeAudio}=require("../src/utils/playYoutubeAudio");
const run=promisify(execFile);
test("ytmp3 uses explicit opt-in, no SaveTube credentials",()=>{
  assert.equal(isExternalAudioEnabled(""),false);
  assert.equal(isExternalAudioEnabled("true"),true);
  assert.equal(isExternalAudioEnabled("false"),false);
});
test("exact authorized recording ID only",()=>{
  const id="abcdefghijk",link="https://www.youtube.com/watch?v="+id;
  assert.equal(isAuthorizedExternal(link,id),true);
  for(const bad of ["","abcdefghijkl","abcdefghijK"])assert.equal(isAuthorizedExternal(link,bad),false);
  assert.equal(isAuthorizedExternal(link+"&extra=1",id),false);
  assert.equal(isAuthorizedExternal("https://example.org/watch?v="+id,id),false);
});
test("real synthetic AAC M4A converts to valid MP3 and native MP3 remains intact",async t=>{
  const dir=await mkdtemp(join(tmpdir(),"runner-audio-test-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const m4a=join(dir,"fixture.m4a"),mp3=join(dir,"fixture.mp3");
  await run("ffmpeg",["-nostdin","-v","error","-f","lavfi","-i","sine=frequency=330:duration=1","-c:a","aac",m4a]);
  const converted=await normalizeAudio(m4a,mp3);
  assert.equal(converted.mimetype,"audio/mpeg");
  assert.equal(converted.format,"mp3");
  assert.deepEqual(converted.buffer,await readFile(mp3));
  const intact=await normalizeAudio(mp3,join(dir,"unused.mp3"));
  assert.deepEqual(intact.buffer,converted.buffer);
  await assert.rejects(readExternalMp3(m4a),{code:"YTMP3_INVALID_AUDIO"});
  const link=join(dir,"link.mp3");
  await symlink(mp3,link);
  await assert.rejects(normalizeAudio(link,join(dir,"unsafe.mp3")),{code:"YTMP3_INVALID_AUDIO"});
});
