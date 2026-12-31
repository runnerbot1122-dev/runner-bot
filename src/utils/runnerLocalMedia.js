// src/utils/runnerLocalMedia.js
"use strict";

const fs = require("node:fs/promises");
const { createWriteStream } = require("node:fs");
const { pipeline } = require("node:stream/promises");
const { Transform } = require("node:stream");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const os = require("node:os"), path = require("node:path");
const exec = promisify(execFile);
const btchMedia = require("./btchMedia"); // <-- Importa o novo adaptador

const ID = /^[A-Za-z0-9_-]{11}$/;
const MAX_INPUT = 24 * 1024 * 1024, MAX_OUTPUT = 12 * 1024 * 1024, MAX_SECONDS = 600;
const fail = code => Object.assign(Error(code), { code });

const DIAGNOSTIC_CODES = new Set([
  "AGE_RESTRICTED", "AUTH_FAILED", "BOT_CHECK", "INVALID_ARGUMENT",
  "INVALID_STATE", "INVALID_URL", "MEMBERS_ONLY", "NO_FORMAT", "NOT_FOUND",
  "NOT_STARTED", "PLAYER_SOLVE_FAILED", "PREMIUM_ONLY", "PRIVATE",
  "RATE_LIMITED", "REGION_BLOCKED", "REQUEST_FAILED",
  "ERR_MODULE_NOT_FOUND", "ERR_REQUIRE_ESM", "ERR_PACKAGE_PATH_NOT_EXPORTED",
  "ECONNRESET", "ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ETIMEDOUT",
  "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_SOCKET", "ENOSPC", "EACCES", "ENOENT"
]);

function localDiagnostic(error, phase, signal) {
  const code = signal.aborted || error?.name === "TimeoutError" || error?.name === "AbortError"
    ? "PLAY_LOCAL_TIMEOUT"
    : "PLAY_LOCAL_DOWNLOAD_FAILED";
  const result = fail(code);
  result.localPhase = phase;
  result.providerCode = DIAGNOSTIC_CODES.has(error?.code)
    ? error.code
    : error instanceof TypeError
      ? "TYPE_ERROR"
      : error instanceof SyntaxError
        ? "SYNTAX_ERROR"
        : "UNKNOWN";
  if (DIAGNOSTIC_CODES.has(error?.cause?.code)) result.providerCause = error.cause.code;
  for (const status of [error?.status, error?.statusCode, error?.cause?.status, error?.cause?.statusCode])
    if (Number.isInteger(status) && status >= 100 && status <= 599) {
      result.status = status;
      break;
    }
  return result;
}

const watch = id => "https://www.youtube.com/watch?v=" + id;

function videoId(value) {
  if (typeof value !== "string") return null;
  if (ID.test(value)) return value;
  try {
    const u = new URL(value);
    if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
    const id = u.hostname === "youtu.be"
      ? u.pathname.slice(1)
      : ["www.youtube.com", "youtube.com", "m.youtube.com"].includes(u.hostname) && u.pathname === "/watch"
        ? u.searchParams.get("v")
        : null;
    return ID.test(id || "") ? id : null;
  } catch {
    return null;
  }
}

function boundedInput(max) {
  let total = 0;
  return new Transform({
    transform(chunk, encoding, cb) {
      total += chunk.length;
      cb(total > max ? fail("PLAY_INPUT_TOO_LARGE") : null, chunk);
    },
  });
}

function safeText(value, max) {
  return String(value || "").replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, max);
}

async function convertMp3(input, output, signal) {
  try {
    await exec("ffmpeg", [
      "-nostdin", "-hide_banner", "-loglevel", "error",
      "-protocol_whitelist", "file,pipe",
      "-threads", "1", "-i", input,
      "-map", "0:a:0", "-vn", "-sn", "-dn",
      "-map_metadata", "-1",
      "-c:a", "libmp3lame", "-b:a", "128k",
      "-threads", "1", "-fs", String(MAX_OUTPUT),
      output
    ], { signal, timeout: 30000, maxBuffer: 64 * 1024 });
    const st = await fs.stat(output);
    if (!st.isFile() || st.size < 1 || st.size >= MAX_OUTPUT) throw fail("PLAY_MP3_INVALID");
    const { stdout } = await exec("ffprobe", [
      "-v", "error",
      "-protocol_whitelist", "file,pipe",
      "-select_streams", "a:0",
      "-show_entries", "stream=codec_name:format=duration",
      "-of", "json", output
    ], { signal, timeout: 5000, maxBuffer: 64 * 1024 });
    const p = JSON.parse(stdout);
    if (p.streams?.[0]?.codec_name !== "mp3" ||
        !Number.isFinite(Number(p.format?.duration)) ||
        Number(p.format.duration) <= 0 ||
        Number(p.format.duration) > MAX_SECONDS + 2) {
      throw fail("PLAY_MP3_INVALID");
    }
  } catch (e) {
    if (e?.code === "PLAY_MP3_INVALID") throw e;
    throw fail(signal?.aborted ? "PLAY_LOCAL_TIMEOUT" : "PLAY_CONVERSION_FAILED");
  }
}

function createLocalMedia({
  search = async query => require("yt-search")(query),
  loadSdk = () => import("@distube/ytdl-core"),
  convert = convertMp3,
} = {}) {
  let searching = false, downloading = false, sdkClient = null;

  // As funções searchTracks e downloadTrack agora delegam para o btchMedia.
  async function searchTracks(query) {
    return btchMedia.searchTracks(query);
  }

  async function downloadTrack(link) {
    return btchMedia.downloadTrack(link);
  }

  return { searchTracks, downloadTrack };
}

module.exports = { createLocalMedia, localMedia: createLocalMedia(), convertMp3 };
