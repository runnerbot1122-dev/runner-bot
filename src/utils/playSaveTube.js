"use strict";
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { mkdtemp, readFile, rm, lstat } = require("node:fs/promises");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const run = promisify(execFile);
const worker = require.resolve("../../scripts/play-savetube.mjs");

function isSaveTubeConfigured(secret = process.env.SOCIAL_DL_SAVETUBE_SECRET) {
  // Match the 16-byte hexadecimal representation accepted by social-dl 2.4.5.
  return typeof secret === "string" && secret.replace(/[^a-f0-9]/gi, "").length === 32;
}

function isAuthorizedExternal(link, configured = process.env.RUNNER_MEDIA_AUTHORIZED_VIDEO_IDS) {
  const match = /^https:\/\/www\.youtube\.com\/watch\?v=([A-Za-z0-9_-]{11})$/.exec(link || "");
  if (!match || typeof configured !== "string" || configured.length > 12000) return false;
  return configured.split(",").map(value => value.trim()).some(id => /^[A-Za-z0-9_-]{11}$/.test(id) && id === match[1]);
}

async function readExternalMp3(filename) {
  try {
    const info = await lstat(filename);
    if (!info.isFile() || info.size < 1 || info.size > 32 * 1024 * 1024) throw Error("Invalid MP3 size");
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
  if (!match || !isAuthorizedExternal(link)) throw Object.assign(Error("External source not authorized"), {code: "EXTERNAL_NOT_AUTHORIZED"});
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
module.exports = {downloadExternalAudio, isSaveTubeConfigured, isAuthorizedExternal, readExternalMp3};
