"use strict";
// Shared local conversion for the isolated original-audio pilot.
const fs=require("node:fs/promises");
const {execFile}=require("node:child_process");
const {promisify}=require("node:util");
const exec=promisify(execFile);
const MAX_OUTPUT=12*1024*1024;
const fail=code=>Object.assign(Error(code),{code});
async function convertOpus(input, output, signal, expectedMs) {
    try {
        await exec("ffmpeg", ["-nostdin","-hide_banner","-loglevel","error",
            "-protocol_whitelist","file,pipe","-threads","1","-i",input,
            "-map","0:a:0","-vn","-sn","-dn","-map_metadata","-1",
            "-c:a","libopus","-b:a","96k","-ar","48000","-ac","1","-threads","1",
            "-fs",String(MAX_OUTPUT),"-t","602","-f","ogg",output],
            {signal,timeout:45000,maxBuffer:65536});
        const st = await fs.stat(output);
        if (!st.isFile() || !st.size || st.size >= MAX_OUTPUT) throw Error("SIZE");
        const {stdout} = await exec("ffprobe", ["-v","error","-protocol_whitelist","file,pipe",
            "-select_streams","a:0","-show_entries","stream=codec_name:format=duration,format_name",
            "-of","json",output], {signal,timeout:5000,maxBuffer:65536});
        const p = JSON.parse(stdout), seconds = Number(p.format?.duration);
        if (p.streams?.[0]?.codec_name !== "opus" || p.format?.format_name !== "ogg" ||
            !Number.isFinite(seconds) || seconds <= 0 || seconds > 602 ||
            Math.abs(seconds - expectedMs / 1000) > Math.max(3, expectedMs / 1000 * 0.05)) throw Error("INVALID");
    } catch {
        throw fail(signal.aborted ? "PLAY_LOCAL_TIMEOUT" : "PLAY_LAVALINK_CONVERSION");
    }
}
module.exports={convertOpus};
