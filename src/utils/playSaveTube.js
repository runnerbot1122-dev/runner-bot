"use strict";
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { mkdtemp, readFile, rm } = require("node:fs/promises");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const run = promisify(execFile);
const worker = require.resolve("../../scripts/play-savetube.mjs");

function isSaveTubeConfigured(secret = process.env.SOCIAL_DL_SAVETUBE_SECRET) {
  // Match the 16-byte hexadecimal representation accepted by social-dl 2.4.4.
  return typeof secret === "string" && secret.length === 32 && /^[a-f0-9]+$/i.test(secret);
}

async function readExternalMp3(filename) {
  try {
    const {stdout} = await run("ffprobe", [
      "-v", "error", "-protocol_whitelist", "file", "-format_whitelist", "mp3",
      "-show_entries", "format=format_name:stream=codec_name,codec_type",
      "-of", "json", filename,
    ], {env: {PATH: process.env.PATH}, timeout: 10000, killSignal: "SIGKILL"});
    const {format, streams} = JSON.parse(stdout);
    const audio = streams.filter(stream => stream.codec_type === "audio");
    if (format.format_name !== "mp3" || audio.length !== 1 || audio[0].codec_name !== "mp3") {
      throw Error("Invalid MP3");
    }
    return {buffer: await readFile(filename), format: "mp3", mimetype: "audio/mpeg"};
  } catch {
    throw Object.assign(Error("SaveTube audio validation failed"), {code: "SAVETUBE_INVALID_AUDIO"});
  }
}

async function downloadExternalAudio(link) {
  const match = /^https:\/\/www\.youtube\.com\/watch\?v=([A-Za-z0-9_-]{11})$/.exec(link);
  if (!match) throw Error("Invalid video link");
  if (!isSaveTubeConfigured()) {
    throw Object.assign(Error("SaveTube is not configured"), {code: "CONFIG"});
  }
  const dir = await mkdtemp(join(tmpdir(), "runner-play-"));
  const env = { PATH: process.env.PATH, HOME: dir, SOCIAL_DL_SAVETUBE_SECRET: process.env.SOCIAL_DL_SAVETUBE_SECRET };
  // Preserve transport settings without handing the worker the bot or database credentials.
  for (const key of ["HTTPS_PROXY","HTTP_PROXY","NODE_USE_ENV_PROXY","NODE_EXTRA_CA_CERTS"]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  try {
    try {
      await run(process.execPath, [worker, match[1]], {cwd: dir, env, timeout: 90000, killSignal: "SIGKILL"});
    } catch {
      throw Object.assign(Error("SaveTube download failed"), {code: "SAVETUBE_DOWNLOAD_FAILED"});
    }
    return await readExternalMp3(join(dir, "audio.mp3"));
  } finally {
    await rm(dir,{recursive:true,force:true});
  }
}
module.exports = {downloadExternalAudio, isSaveTubeConfigured, readExternalMp3};
