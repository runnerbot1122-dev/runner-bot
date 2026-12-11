// Provider adapter: invoked only for an explicitly authorized recording.
// The parent process applies filesystem permissions and validates the output.
import {lstat} from "node:fs/promises";
import {youtubeMp3Save} from "social-dl/ytmp3";
const videoId=process.argv[2];
if(!/^[A-Za-z0-9_-]{11}$/.test(videoId||""))throw Error("Invalid recording ID");
await youtubeMp3Save("https://www.youtube.com/watch?v="+videoId,"./source.m4a");
const file=await lstat("./source.m4a");
if(!file.isFile()||file.size<1||file.size>32*1024*1024)throw Error("Invalid source size");
