"use strict";
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { mkdtemp, readFile, rm } = require("node:fs/promises");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const run = promisify(execFile);
const worker = require.resolve("../../scripts/play-savetube.mjs");

async function downloadExternalAudio(link) {
  const match = /^https:\/\/www\.youtube\.com\/watch\?v=([A-Za-z0-9_-]{11})$/.exec(link);
  if (!match) throw Error("Invalid video link");
  const dir = await mkdtemp(join(tmpdir(), "runner-play-"));
  const env = { PATH: process.env.PATH, HOME: dir, SOCIAL_DL_SAVETUBE_SECRET: process.env.SOCIAL_DL_SAVETUBE_SECRET };
  // Preserve transport settings without handing the worker the bot or database credentials.
  for (const key of ["HTTPS_PROXY","HTTP_PROXY","NODE_USE_ENV_PROXY","NODE_EXTRA_CA_CERTS"]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  try {
    await run(process.execPath, [worker,match[1]], {cwd:dir,env,timeout:90000,killSignal:"SIGKILL"});
    const {stdout} = await run("ffprobe", ["-v","error","-show_entries","stream=codec_name,codec_type","-of","json","audio.mp3"], {cwd:dir,env,timeout:10000});
    const streams = JSON.parse(stdout).streams;
    if (streams.filter(s=>s.codec_type==="audio").length !== 1 || !streams.some(s=>s.codec_name==="mp3")) throw Error("Invalid MP3");
    return {buffer:await readFile(join(dir,"audio.mp3")),format:"mp3",mimetype:"audio/mpeg"};
  } finally {
    await rm(dir,{recursive:true,force:true});
  }
}
module.exports = {downloadExternalAudio};
