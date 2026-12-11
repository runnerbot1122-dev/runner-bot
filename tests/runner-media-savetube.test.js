"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {execFile} = require("node:child_process");
const {promisify} = require("node:util");
const {mkdtemp, readFile, rm} = require("node:fs/promises");
const {tmpdir} = require("node:os");
const {join} = require("node:path");
const {isSaveTubeConfigured, isAuthorizedExternal, readExternalMp3} = require("../src/utils/playSaveTube");
const run = promisify(execFile);

test("SaveTube needs a configured 16-byte key", () => {
  assert.equal(isSaveTubeConfigured(""), false);
  assert.equal(isSaveTubeConfigured("  "), false);
  assert.equal(isSaveTubeConfigured("placeholder"), false);
  assert.equal(isSaveTubeConfigured("ab".repeat(16)), true);
});

test("an MP3 is delivered intact and the same audio inside MP4 is rejected", async t => {
  const dir = await mkdtemp(join(tmpdir(), "runner-test-audio-"));
  t.after(() => rm(dir, {recursive:true, force:true}));
  const audio = join(dir, "tone.mp3");
  const mislabeled = join(dir, "mislabeled.mp3");
  await run("ffmpeg", ["-nostdin","-v","error","-f","lavfi","-i","sine=frequency=330:duration=1",
    "-c:a","libmp3lame","-b:a","128k",audio]);
  const result = await readExternalMp3(audio);
  assert.equal(result.mimetype, "audio/mpeg");
  assert.equal(result.format, "mp3");
  assert.deepEqual(result.buffer, await readFile(audio));
  await run("ffmpeg", ["-nostdin","-v","error","-i",audio,"-c:a","copy","-f","mp4",mislabeled]);
  await assert.rejects(readExternalMp3(mislabeled), {code:"SAVETUBE_INVALID_AUDIO"});
});


test("external source authorization requires exact configured video ID and canonical URL",()=>{
  const id="abcdefghijk",link="https://www.youtube.com/watch?v="+id;
  assert.equal(isAuthorizedExternal(link,id),true);
  assert.equal(isAuthorizedExternal(link,""),false);
  assert.equal(isAuthorizedExternal(link,"abcdefghijkl"),false);
  assert.equal(isAuthorizedExternal(link+"&extra=1",id),false);
  assert.equal(isAuthorizedExternal("https://example.org/watch?v="+id,id),false);
});
