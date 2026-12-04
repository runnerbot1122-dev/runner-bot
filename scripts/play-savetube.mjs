// Isolated downloader process. Only SaveTube CDN requests are allowed.
import { stat } from 'node:fs/promises';
import { savetubeSave } from 'social-dl/savetube';

const limit = 32 * 1024 * 1024;
const videoId = process.argv[2];
if (!/^[A-Za-z0-9_-]{11}$/.test(videoId || '')) throw Error('Invalid video');
const request = globalThis.fetch;
globalThis.fetch = async (input, options = {}) => {
  const url = new URL(input);
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !/^(media|cdn[0-9]+)\.savetube\.vip$/.test(url.hostname)) throw Error('Unknown CDN');
  const response = await request(url, {...options, redirect: 'error', signal: AbortSignal.timeout(45000)});
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw Error('Provider unavailable');
  }
  const max = url.pathname.startsWith('/media/') ? limit : 1024 * 1024;
  let size = 0;
  const stream = response.body.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      size += chunk.byteLength;
      if (size > max) throw Error('Response too large');
      controller.enqueue(chunk);
    },
  }));
  return new Response(stream, {status: response.status, headers: response.headers});
};
await savetubeSave('https://www.youtube.com/watch?v=' + videoId, 'audio.mp3', 'mp3', {audioOnly:true});
const file = await stat('audio.mp3');
if (!file.isFile() || !file.size || file.size > limit) throw Error('Invalid audio size');
