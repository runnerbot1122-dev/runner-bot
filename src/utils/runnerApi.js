"use strict";

const BASE_URL = (process.env.RUNNER_API_URL || "http://51.75.118.149:20071").replace(/\/+$/, "");

function extrairVideoId(linkOrId) {
    if (!linkOrId) return null;
    const str = String(linkOrId);
    const m = /(?:v=|\/shorts\/|youtu\.be\/)([A-Za-z0-9_-]{11})/.exec(str);
    if (m) return m[1];
    if (/^[A-Za-z0-9_-]{11}$/.test(str)) return str;
    return null;
}

function normalizarItem(item) {
    const link = item.url || item.link || item.videoUrl ||
        (item.videoId ? `https://www.youtube.com/watch?v=${item.videoId}` : null);
    if (!link) return null;
    const videoId = item.videoId || extrairVideoId(link);
    return {
        videoId,
        title: String(item.title || item.titulo || "YouTube").slice(0, 250),
        artist: String(item.author || item.artist || item.channel || item.autor || "Artista não informado").slice(0, 150),
        link: link.startsWith("http") ? link : `https://www.youtube.com/watch?v=${videoId}`,
        duration_ms: Number.isFinite(item.seconds) ? item.seconds * 1000 :
            Number.isFinite(item.duration) ? item.duration * 1000 : null,
        thumbnailUrl: item.thumbnail || item.thumb || item.thumbnailUrl || null
    };
}

async function buscarYoutube(query) {
    const url = `${BASE_URL}/api/search/yt?q=${encodeURIComponent(query)}`;
    const res = await fetch(url, { headers: { "Accept": "application/json" } });
    if (!res.ok) {
        const err = new Error(`Erro na busca: HTTP ${res.status}`);
        err.status = res.status;
        throw err;
    }
    const json = await res.json();

    const rawList =
        json?.data?.videos ||
        json?.videos ||
        json?.data?.results ||
        json?.results ||
        json?.data ||
        (Array.isArray(json) ? json : []);

    if (!Array.isArray(rawList) || !rawList.length) return [];

    return rawList
        .map(normalizarItem)
        .filter(item => item && item.link);
}

async function baixarAudio(link) {
    const url = `${BASE_URL}/api/dl/ytmp3?url=${encodeURIComponent(link)}`;
    const res = await fetch(url, { headers: { "Accept": "application/json" } });
    if (!res.ok) {
        const err = new Error(`Erro no download: HTTP ${res.status}`);
        err.status = res.status;
        throw err;
    }
    const json = await res.json();
    const data = json?.data || json;

    const audioUrl =
        data?.downloadUrl || data?.url || data?.audio || data?.link || data?.mp3;
    const base64 = data?.base64 || data?.buffer;

    let buffer = null;
    if (base64 && typeof base64 === "string") {
        buffer = Buffer.from(base64.replace(/^data:audio\/\w+;base64,/, ""), "base64");
    } else if (audioUrl) {
        const audioRes = await fetch(audioUrl);
        if (!audioRes.ok) {
            const err = new Error(`Falha ao baixar o MP3: HTTP ${audioRes.status}`);
            err.status = audioRes.status;
            throw err;
        }
        buffer = Buffer.from(await audioRes.arrayBuffer());
    }

    if (!buffer || !buffer.length) {
        const err = new Error("O serviço não retornou um MP3 válido");
        err.code = "PLAY_MP3_INVALID";
        throw err;
    }

    const title = String(data?.title || data?.titulo || "runner-media");
    const safeName = title.replace(/[\\/:*?"<>|\r\n\x00-\x1f]/g, "_").slice(0, 90) || "runner-media";

    return {
        buffer,
        audioBuffer: buffer,
        format: "mp3",
        mimetype: "audio/mpeg",
        fileName: `${safeName}.mp3`,
        title,
        artist: String(data?.artist || data?.author || data?.channel || ""),
        thumbnailUrl: data?.thumbnail || data?.thumb || null
    };
}

module.exports = { buscarYoutube, baixarAudio };
