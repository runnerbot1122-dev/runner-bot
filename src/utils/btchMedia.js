// src/utils/btchMedia.js
"use strict";

const { yts, youtube } = require("btch-downloader");
const {safeError,createDeadlineCall,boundedAudio,verifyMp3}=require("./runnerAudioResponseSafety");
const searchCall=createDeadlineCall(),mediaCall=createDeadlineCall();

/**
 * Cria um erro com a propriedade `code` para ser tratado pelo runnerMediaFlow.
 */
function fail(code) {
  return Object.assign(new Error(code), { code });
}

/**
 * Pesquisa faixas no YouTube usando btch-downloader.
 * @param {string} query - Termo de busca.
 * @returns {Promise<Array>} Lista de objetos "track".
 */
async function searchTracks(query) {
  const signal=AbortSignal.timeout(20000);
  try {
    const results = await searchCall(()=>yts(query),signal);
    // O formato de retorno pode variar. Supomos que `results.videos` seja o array.
    const videos = results?.videos || results?.data || [];
    if (!videos.length) return [];

    return videos.map(video => ({
      videoId: video.videoId,
      title: video.title,
      artist: video.author?.name || video.author || "Desconhecido",
      link: `https://www.youtube.com/watch?v=${video.videoId}`,
      duration_ms: (video.duration?.seconds || video.seconds || 0) * 1000,
      thumbnailUrl: video.thumbnailUrl || `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg`,
    }));
  } catch (error) {
    const safe=safeError(error,"PLAY_SEARCH_FAILED",signal);
    console.error("[btchMedia] search",safe.code);
    throw safe;
  }
}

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

module.exports = { searchTracks, downloadTrack };
