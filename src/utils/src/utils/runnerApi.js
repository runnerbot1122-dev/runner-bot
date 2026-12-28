// src/utils/runnerApi.js
"use strict";

const BASE_URL = process.env.RUNNER_API_URL || "http://51.75.118.149:20071";

async function searchYouTube(query) {
  const res = await fetch(`${BASE_URL}/api/search/yt?q=${encodeURIComponent(query)}`);
  if (!res.ok) throw new Error(`Erro na busca: ${res.status}`);
  const json = await res.json();
  if (!json.successo || !json.data?.videos?.length) {
    throw new Error("Nenhum resultado encontrado na API");
  }
  return json.data.videos; // Array de vídeos
}

async function downloadAudio(videoUrl) {
  const res = await fetch(`${BASE_URL}/api/dl/ytmp3?url=${encodeURIComponent(videoUrl)}`);
  if (!res.ok) throw new Error(`Erro no download: ${res.status}`);
  const json = await res.json();
  if (!json.sucesso) throw new Error(json.mensagem || "Falha no download do áudio");
  return json.data; // Contém a URL ou buffer do áudio, dependendo da API
}

module.exports = { searchYouTube, downloadAudio };
