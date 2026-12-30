"use strict";

const { randomUUID } = require("node:crypto");
const { localMedia } = require("./runnerLocalMedia");
const { lavalinkMedia } = require("./runnerLavalinkMedia");
const useLavalink = () => process.env.PLAY_PROVIDER === "lavalink";
function allowedLavalinkTrack(link, env = process.env) {
    let id;
    try {
        const u = new URL(link);
        if (u.origin !== "https://www.youtube.com" || u.pathname !== "/watch") return false;
        id = u.searchParams.get("v");
    } catch { return false; }
    return /^[A-Za-z0-9_-]{11}$/.test(id || "") &&
        String(env.PLAY_AUTHORIZED_IDS || "").split(",").map(s=>s.trim()).includes(id);
}

const TYPES = { audio: "mp3", document: "mp3", video: "mp4" };
const TOKEN = /^[a-f0-9]{32}$/;

function createFlow({
    logger = console,
    searchTracks = localMedia.searchTracks,
    downloadTrack = localMedia.downloadTrack,
    now = Date.now,
    ttlMs = 300000,
    maxMenus = 500,
    maxActive = 1,
    queueLimit = 0,
    perChatLimit = 4,
    authorizeTrack = () => true
} = {}) {
    const menus = new Map();
    let active = 0;
    let tail = Promise.resolve();
    const pendingByChat = new Map();

    function same(ctx, menu) {
        return Boolean(
            ctx.chat && ctx.sender && ctx.sock &&
            ctx.chat === menu.chat &&
            ctx.sender === menu.sender &&
            ctx.sock === menu.sock &&
            ctx.sessionId === menu.sessionId
        );
    }

    function sweep() {
        for (const [key, menu] of menus) {
            if (menu.expires <= now()) menus.delete(key);
        }
    }

    function reply(ctx, text) {
        return ctx.replyNYX(text, "bot");
    }

    function diagnostic(stage, error) {
        const code = typeof error?.code === "string" && /^[A-Z0-9_]{1,60}$/.test(error.code) ? error.code : "UNKNOWN";
        const status = Number.isInteger(error?.status) && error.status >= 100 && error.status <= 599 ? error.status : "-";
        const scheme = error?.code === "PLAY_API_UNAUTHORIZED" && ["bearer","basic","digest","apikey"].includes(error.authScheme) ? " auth=" + error.authScheme : "";
        const phase = ["sdk_import","sdk_init","metadata","temporary_file","stream","conversion","output"].includes(error?.localPhase) ? " phase=" + error.localPhase : "";
        const provider = typeof error?.providerCode === "string" && /^[A-Z_]{1,40}$/.test(error.providerCode) ? " provider=" + error.providerCode : "";
        const cause = typeof error?.providerCause === "string" && /^[A-Z_]{1,40}$/.test(error.providerCause) ? " cause=" + error.providerCause : "";
        logger?.warn?.("[PLAY] stage=" + stage + " code=" + code + " status=" + status + scheme + phase + provider + cause);
    }

    function message(error, stage) {
        if(error?.code === "PLAY_NOT_AUTHORIZED") return "O áudio desta faixa não está disponível para envio. Você pode acessar a faixa pelo link do menu.";
        if(error?.code === "PLAY_LAVALINK_CONFIG") return "O servidor Lavalink ainda não está configurado.";
        if(error?.code === "PLAY_LAVALINK_SEARCH") return "O Lavalink não conseguiu concluir a pesquisa.";
        if(error?.code === "PLAY_LAVALINK_STREAM") return "O Lavalink não entregou o áudio. Você pode abrir a faixa pelo link do menu.";
        if(error?.code === "PLAY_LAVALINK_CONVERSION") return "Não consegui validar o áudio em Opus.";
        if(error?.code === "PLAY_LOCAL_TIMEOUT") return "A consulta ou conversão demorou mais que o esperado.";
        if(error?.providerCode === "BOT_CHECK" || error?.providerCause === "BOT_CHECK") return "O YouTube recusou a solicitação automatizada. Você pode abrir a faixa pelo link do menu.";
        if(error?.code === "PLAY_LOCAL_DOWNLOAD_FAILED") return "Não consegui receber o áudio do provedor.";
        if(error?.code === "PLAY_SEARCH_FAILED") return "Não consegui concluir a pesquisa.";
        if(error?.code === "PLAY_CONVERSION_FAILED") return "Não consegui converter o arquivo em MP3.";
        if(error?.code === "PLAY_SDK_UNAVAILABLE") return "O processador de mídia não está disponível neste servidor.";
        if(error?.code === "PLAY_DURATION_LIMIT") return "A faixa excede a duração suportada pelo processamento.";
        if(error?.code === "PLAY_INPUT_TOO_LARGE") return "O arquivo excede o tamanho suportado pelo processamento.";
        if(error?.code === "PLAY_INVALID_VIDEO" || error?.code === "PLAY_NO_AUDIO") return "Não encontrei áudio disponível para este vídeo.";
        if(error?.status === 401) return "A API de mídia recusou a autenticação (HTTP 401). O endereço ou as credenciais do serviço precisam ser conferidos.";
        if(error?.code === "PLAY_API_CONFIG_INVALID") return "A configuração de autenticação da API de mídia está incompleta ou inválida.";
        if (error?.code === "PLAY_BUSY") {
            return "⏳ A busca de músicas está ocupada. Tente novamente em alguns segundos.";
        }
        if (error?.code === "PLAY_QUERY_TOO_LONG") {
            return "❌ A pesquisa é muito longa. Envie até 200 caracteres.";
        }
        if (error?.code === "PLAY_MP3_TOO_LARGE") {
            return "❌ O áudio excede o tamanho máximo permitido para envio.";
        }
        if (error?.code === "PLAY_MP3_INVALID" || error?.code === "PLAY_MP3_MISSING") {
            return "❌ Não consegui validar o áudio baixado.";
        }
        if (error?.status === 429) {
            return "⏳ Limite de processamento atingido. Tente novamente mais tarde.";
        }
        if (stage === "menu") return "Encontrei a faixa, mas não consegui confirmar o envio do menu. Confira a conversa antes de repetir.";
        if (stage === "download") return "A pesquisa funcionou, mas a API não entregou o arquivo de áudio.";
        if (stage === "delivery") return "O arquivo foi recebido, mas não consegui confirmar o envio pelo WhatsApp. Confira a conversa antes de repetir.";
        if (stage === "search") return "Não consegui concluir a pesquisa na API de mídia.";
        return "❌ Não consegui concluir a operação de mídia agora.";
    }

    async function search(ctx, render, renderPreview) {
        const query = (Array.isArray(ctx.args) ? ctx.args : []).join(" ").trim();
        if (!query || query.length > 200) {
            return reply(ctx, "🎵 Uso: " + ctx.prefix + "play nome da faixa (até 200 caracteres).");
        }
        if (!ctx.chat || !ctx.sender || !ctx.sock) {
            return reply(ctx, "❌ Contexto inválido.");
        }

        let stage = "search_notice";
        try {
            await reply(ctx, "🔎 Buscando sua música aguarde...");

            stage = "search";
            const resultados = await searchTracks(query);
            if (!resultados.length) {
                return reply(ctx, "Nenhum resultado encontrado, me desculpe 😕.");
            }

            const first = resultados.find(item => authorizeTrack(item.link));
            if (!first) return reply(ctx, "Nenhuma faixa disponível para envio.");
            const track = {
                id: first.videoId || first.link,
                title: first.title,
                artist: first.artist,
                link: first.link,
                videoLink: first.link,
                externalLink: first.link,
                duration_ms: first.duration_ms || null,
                thumbnailUrl: first.thumbnailUrl || null,
                formats: ["mp3"]
            };

            sweep();
            while (menus.size >= maxMenus) {
                menus.delete(menus.keys().next().value);
            }

            const token = randomUUID().replace(/-/g, "");
            const types = Object.keys(TYPES).filter(type => track.formats.includes(TYPES[type]));
            menus.set(token, {
                track,
                types,
                chat: ctx.chat,
                sender: ctx.sender,
                sock: ctx.sock,
                sessionId: ctx.sessionId,
                expires: now() + ttlMs
            });

            stage = "menu";
            try {
                await render(ctx, track, types, token, resultados.length);
            } catch (error) {
                menus.delete(token);
                throw error;
            }
        } catch (error) {
            diagnostic(stage, error);
            await reply(ctx, message(error, stage));
        }
    }

    async function choose(ctx, send) {
        const [type, token, ...rest] = ctx.args || [];
        sweep();
        const menu = typeof token === "string" && TOKEN.test(token)
            ? menus.get(token)
            : null;

        if (
            rest.length || !menu || !same(ctx, menu) ||
            !menu.types.includes(type)
        ) {
            return reply(
                ctx,
                "❌ Opção inválida ou expirada. Faça uma nova pesquisa com " + ctx.prefix + "play."
            );
        }
        const scope = JSON.stringify([ctx.sessionId || "", ctx.chat]);
        const chatCount = pendingByChat.get(scope) || 0;
        if (active >= maxActive + queueLimit || (queueLimit && chatCount >= perChatLimit)) {
            return reply(ctx, "⏳ Já existe um processamento ativo. Tente novamente em instantes.");
        }

        menus.delete(token);
        active++;
        pendingByChat.set(scope, chatCount + 1);
        const previous = tail;
        let release;
        if (queueLimit) tail = new Promise(resolve => { release = resolve; });
        const position = active;
        let stage = "download_notice";
        try {
            if (queueLimit && position > 1) await reply(ctx, "⏳ Pedido na fila: " + position + ".");
            if (queueLimit) await previous;
            await reply(ctx, "⏳ Preparando a mídia...");

            stage = "download";
            const link = menu.track.externalLink || menu.track.link;
            if (!authorizeTrack(link)) throw Object.assign(Error("PLAY_NOT_AUTHORIZED"),{code:"PLAY_NOT_AUTHORIZED"});
            const arquivo = await downloadTrack(link);
            if (!Buffer.isBuffer(arquivo?.buffer) || !arquivo.buffer.length) throw Object.assign(Error("Invalid media payload"), {code:"PLAY_MP3_INVALID"});
            const titulo = String(arquivo.title || menu.track.title || "runner-media");
            const nomeSeguro = titulo
                .replace(/[\\/:*?"<>|\r\n\x00-\x1f]/g, "_")
                .slice(0, 100) || "runner-media";
            const format = arquivo.format || TYPES[type] || "mp3";
            const fileName = arquivo.fileName || nomeSeguro + "." + format;
            const payload = { mimetype: arquivo.mimetype || "audio/mpeg", fileName };

            if (type === "document") {
                payload.document = arquivo.buffer;
                payload.caption = "📄 " + titulo;
            } else if (type === "audio") {
                payload.audio = arquivo.buffer;
                payload.ptt = false;
                payload.mimetype = arquivo.mimetype || "audio/mpeg";
            } else {
                payload.video = arquivo.buffer;
                payload.caption = "🎬 " + titulo;
            }

            const thumb = arquivo.thumbnailUrl || menu.track.thumbnailUrl;
            if (thumb) {
                const artista = arquivo.artist || menu.track.artist || "Artista não informado";
                try {
                    await send(
                        ctx.sock,
                        ctx.chat,
                        {
                            image: { url: thumb },
                            caption: "🎵 " + titulo + " — " + artista + "\n🎼 YouTube"
                        },
                        ctx.message
                    );
                } catch (error) {
                    diagnostic("thumbnail", error);
                }
            }

            stage = "delivery";
            await send(ctx.sock, ctx.chat, payload, ctx.message);
        } catch (error) {
            diagnostic(stage, error);
            await reply(ctx, message(error, stage));
        } finally {
            if (queueLimit) { await previous; release(); }
            active--;
            const remaining = (pendingByChat.get(scope) || 1) - 1;
            if (remaining) pendingByChat.set(scope, remaining); else pendingByChat.delete(scope);
        }
    }

    return { search, choose };
}

const flow = createFlow({
    searchTracks: query => (useLavalink() ? lavalinkMedia : localMedia).searchTracks(query),
    downloadTrack: link => (useLavalink() ? lavalinkMedia : localMedia).downloadTrack(link),
    queueLimit: useLavalink() ? 19 : 0,
    authorizeTrack: link => !useLavalink() || allowedLavalinkTrack(link)
});
module.exports = { createFlow, flow, allowedLavalinkTrack };
