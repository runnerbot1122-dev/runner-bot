// src/utils/btchMedia.js
"use strict";

const { yts, youtube } = require("btch-downloader");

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
  try {
    const results = await yts(query);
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
    console.error("[btchMedia] Erro na pesquisa:", error);
    throw fail("PLAY_SEARCH_FAILED");
  }
}

/**
 * Obtém o link de download de áudio e baixa o arquivo.
 * @param {string} link - URL do vídeo no YouTube.
 * @returns {Promise<object>} Objeto com o buffer e metadados do áudio.
 */
async function downloadTrack(link) {
  try {
    const data = await youtube(link);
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
    const response = await fetch(audioUrl);
    if (!response.ok) {
      throw fail("PLAY_LOCAL_DOWNLOAD_FAILED");
    }
    const buffer = Buffer.from(await response.arrayBuffer());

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
    console.error("[btchMedia] Erro no download:", error);
    if (error.code) throw error;
    throw fail("PLAY_LOCAL_DOWNLOAD_FAILED");
  }
}

module.exports = { searchTracks, downloadTrack };
