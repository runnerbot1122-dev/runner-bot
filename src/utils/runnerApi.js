"use strict";

const DEFAULT_BASE_URL = "http://51.75.118.149:20071";
function apiConfiguration(env=process.env){
    const base = new URL(env.RUNNER_API_URL || DEFAULT_BASE_URL);
    const mode = env.RUNNER_API_AUTH_MODE || "";
    const key = env.RUNNER_API_KEY || "";
    const headers = {"Accept":"application/json"};
    if(!["http:","https:"].includes(base.protocol)||base.username||base.password||base.search||base.hash)
        throw Object.assign(Error("Invalid media API configuration"),{code:"PLAY_API_CONFIG_INVALID"});
    if(mode||key){
        if(base.protocol!=="https:"||!["bearer","x-api-key","apitoken"].includes(mode)||!key||key.length>4096||/[^\x21-\x7e]/.test(key))
            throw Object.assign(Error("Media API authentication requires explicit HTTPS configuration"),{code:"PLAY_API_CONFIG_INVALID"});
        if(mode==="bearer") headers.Authorization="Bearer "+key;
        else if(mode==="x-api-key") headers["x-api-key"]=key;
    }
    return {baseUrl:base.toString().replace(/\/+$/,""),headers,...(mode==="apitoken"?{queryToken:key}:{})};
}
function apiError(res,stage){
    const err=Object.assign(Error("Media API "+stage+" failed"),{status:res.status});
    if(res.status===401){
        err.code="PLAY_API_UNAUTHORIZED";
        const scheme=/^\s*([a-z][a-z0-9_-]*)/i.exec(res.headers?.get?.("www-authenticate")||"")?.[1]?.toLowerCase();
        if(["bearer","basic","digest","apikey"].includes(scheme))err.authScheme=scheme;
    }
    return err;
}
async function apiRequest(endpoint,query,env=process.env,fetchImpl=globalThis.fetch){
    const {baseUrl,headers,queryToken}=apiConfiguration(env);
    const url=new URL(baseUrl+endpoint+query);
    if(queryToken)url.searchParams.set("apitoken",queryToken);
    try{
        return await fetchImpl(url.toString(),{headers,redirect:"error",signal:AbortSignal.timeout(20000)});
    }catch(error){
        // Query credentials can appear in upstream exception text. Never propagate
        // raw request URLs or exception causes to application logging.
        const code=error?.name==="TimeoutError"||error?.name==="AbortError"?"PLAY_API_TIMEOUT":"PLAY_API_NETWORK";
        throw Object.assign(Error("Media API request failed"),{code});
    }
}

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
        duration_ms: Number.isFinite(item.durationSeconds) ? item.durationSeconds * 1000 :
            Number.isFinite(item.seconds) ? item.seconds * 1000 :
            Number.isFinite(item.duration) ? item.duration * 1000 : null,
        thumbnailUrl: item.thumbnail || item.thumb || item.thumbnailUrl || null
    };
}

async function buscarYoutube(query,{env=process.env,fetchImpl=globalThis.fetch}={}) {
    const res = await apiRequest("/api/search/yt?q=",encodeURIComponent(query),env,fetchImpl);
    if (res.status===404) {
        const body=await res.json().catch(()=>null);
        if(body?.successo===false&&body.mensagem==="Nenhum resultado encontrado para a busca")return [];
        throw apiError(res,"search");
    }
    if (!res.ok) throw apiError(res,"search");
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
    const res = await apiRequest("/api/dl/ytmp3?url=",encodeURIComponent(link));
    if (!res.ok) throw apiError(res,"download");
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

module.exports = { buscarYoutube, baixarAudio, apiConfiguration, apiRequest, apiError };
