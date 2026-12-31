// src/utils/btchMedia.js
"use strict";

const { youtube } = require("btch-downloader");
const yts = require("yt-search");
const {safeError,createDeadlineCall,boundedAudio,verifyMp3}=require("./runnerAudioResponseSafety");
const mediaCall=createDeadlineCall();

/**
 * Cria um erro com a propriedade `code` para ser tratado pelo runnerMediaFlow.
 */
function fail(code) {
  return Object.assign(new Error(code), { code });
}

// The locked BTCH release has no search export. Keep search on the existing
// metadata-only dependency and preserve the previous direct-video lookup.
function searchVideoId(value) {
  if (typeof value !== "string") return null;
  if (/^[A-Za-z0-9_-]{11}$/.test(value)) return value;
  try {
    const u = new URL(value);
    if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
    const id = u.hostname === "youtu.be" ? u.pathname.slice(1)
      : ["www.youtube.com","youtube.com","m.youtube.com"].includes(u.hostname) && u.pathname === "/watch" ? u.searchParams.get("v") : null;
    return /^[A-Za-z0-9_-]{11}$/.test(id || "") ? id : null;
  } catch { return null; }
}
function createSearchTracks(search = yts) {
  const searchCall = createDeadlineCall();
  return async function searchTracks(query) {
    if (typeof query !== "string" || !query.trim() || query.length > 200) throw fail("PLAY_QUERY_TOO_LONG");
    const direct = searchVideoId(query.trim());
    const signal = AbortSignal.timeout(20000);
    try {
      const results = await searchCall(() => search(direct ? {videoId: direct} : query), signal);
      const videos = direct ? (results ? [results] : []) : Array.isArray(results?.videos) ? results.videos : [];
      return videos.map(video => {
        const id = searchVideoId(video?.videoId || video?.url);
        if (!id || (direct && id !== direct)) throw fail("PLAY_SEARCH_FAILED");
        return {
          videoId: id,
          title: video.title,
          artist: video.author?.name || video.author || "Desconhecido",
          link: "https://www.youtube.com/watch?v=" + id,
          duration_ms: (video.duration?.seconds || video.seconds || 0) * 1000,
          thumbnailUrl: video.thumbnailUrl || video.thumbnail || "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg",
        };
      });
    } catch (error) {
      const safe = safeError(error, "PLAY_SEARCH_FAILED", signal);
      console.error("[btchMedia] search", safe.code);
      throw safe;
    }
  };
}
const searchTracks = createSearchTracks();

/**
 * Obtém o link de download de áudio e baixa o arquivo.
 * @param {string} link - URL do vídeo no YouTube.
 * @returns {Promise<object>} Objeto com o buffer e metadados do áudio.
 */
let downloadActive=false;
async function downloadTrack(link) {
  if(downloadActive)throw fail("PLAY_BUSY");
  downloadActive=true;
  const signal=AbortSignal.timeout(75000);
  try {
    const data = await mediaCall(()=>youtube(link),signal);
    if(data?.status===false)throw fail("PLAY_LOCAL_DOWNLOAD_FAILED");
    // Tenta encontrar a URL de áudio em diferentes formatos de resposta.
    const audioUrl =
      data?.audio ||
      data?.mp3 ||
      data?.medias?.find(m => m.type === "audio")?.url ||
      data?.medias?.find(m => m.extension === "mp3")?.url;

    if (!audioUrl) {
      throw fail("PLAY_LOCAL_DOWNLOAD_FAILED");
    }

    // Baixa o arquivo de áudio.
    const response = await fetch(audioUrl,{signal});
    if (!response.ok) {
      await response.body?.cancel().catch(()=>{});
      throw fail("PLAY_LOCAL_DOWNLOAD_FAILED");
    }
    const buffer = await boundedAudio(response);
    await verifyMp3(buffer,signal);

    const title = data.title || "Áudio";
    const artist = data.author || "Desconhecido";

    return {
      buffer,
      title,
      artist,
      fileName: title.replace(/[\\/:*?"<>|]/g, "_").slice(0, 90) + ".mp3",
      format: "mp3",
      mimetype: "audio/mpeg",
    };
  } catch (error) {
    const safe=safeError(error,"PLAY_LOCAL_DOWNLOAD_FAILED",signal);
    console.error("[btchMedia] download",safe.code);
    throw safe;
  }finally{downloadActive=false;}
}

module.exports = { searchTracks, downloadTrack, createSearchTracks };
