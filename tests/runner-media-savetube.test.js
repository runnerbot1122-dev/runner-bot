"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {execFile} = require("node:child_process");
const {promisify} = require("node:util");
const {mkdtemp, readFile, rm} = require("node:fs/promises");
const {tmpdir} = require("node:os");
const {join} = require("node:path");
const {isSaveTubeConfigured, readExternalMp3, downloadExternalAudio} = require("../src/utils/playSaveTube");
const run = promisify(execFile);

test("SaveTube needs a configured 16-byte key", () => {
  assert.equal(isSaveTubeConfigured(""), false);
  assert.equal(isSaveTubeConfigured("  "), false);
  assert.equal(isSaveTubeConfigured("placeholder"), false);
  assert.equal(isSaveTubeConfigured("ab".repeat(16)), true);
  assert.equal(isSaveTubeConfigured("AB".repeat(16)), true);
  assert.equal(isSaveTubeConfigured("ab".repeat(16)+"!"), false);
  assert.equal(isSaveTubeConfigured("ab".repeat(16)+"\n"), false);
  assert.equal(isSaveTubeConfigured("z".repeat(32)), false);
  assert.equal(isSaveTubeConfigured("a".repeat(31)), false);
  assert.equal(isSaveTubeConfigured("a".repeat(33)), false);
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

test("missing or malformed SaveTube configuration fails before starting worker", async t => {
  const previous=process.env.SOCIAL_DL_SAVETUBE_SECRET;
  t.after(()=>{if(previous===undefined)delete process.env.SOCIAL_DL_SAVETUBE_SECRET;else process.env.SOCIAL_DL_SAVETUBE_SECRET=previous;});
  for(const value of ["", "placeholder", "ab".repeat(16)+"!"]){
    process.env.SOCIAL_DL_SAVETUBE_SECRET=value;
    await assert.rejects(downloadExternalAudio("https://www.youtube.com/watch?v=c9YaxlSHnPw"),{code:"CONFIG"});
  }
  delete process.env.SOCIAL_DL_SAVETUBE_SECRET;
  await assert.rejects(downloadExternalAudio("https://www.youtube.com/watch?v=c9YaxlSHnPw"),{code:"CONFIG"});
});
