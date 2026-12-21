"use strict";

const { randomUUID } = require("node:crypto");
const { createClient } = require("./runnerMediaClient");

const TYPES = { audio: "mp3", document: "mp3", video: "mp4" };
const TOKEN = /^[a-f0-9]{32}$/;

function createFlow({
    clientFactory = createClient,
    now = Date.now,
    ttlMs = 300000,
    maxMenus = 500,
    maxActive = 1
} = {}) {
    const menus = new Map();
    let active = 0;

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

    function message(error) {
        if (error?.code === "ENOENT") {
            return "❌ O yt-dlp não está instalado ou configurado neste servidor.";
        }
        if (error?.code === "PLAY_BUSY") {
            return "⏳ A busca de músicas está ocupada. Tente novamente em alguns segundos.";
        }
        if (error?.code === "PLAY_QUERY_TOO_LONG") {
            return "❌ A pesquisa é muito longa. Envie até 200 caracteres.";
        }
        if (error?.code === "YT_DLP_INVALID_RUNTIME") {
            return "❌ A configuração do runtime JavaScript do yt-dlp está inválida.";
        }
        if (error?.code === "PLAY_MP3_TOO_LARGE") {
            return "❌ O áudio excede o tamanho máximo permitido para envio.";
        }
        if (error?.code === "PLAY_MP3_INVALID" || error?.code === "PLAY_MP3_MISSING") {
            return "❌ Não consegui validar o áudio baixado.";
        }
        if (error?.code === "PENDING") {
            return "⏳ O processamento ainda não terminou. Não reenviamos o job automaticamente.";
        }
        if (error?.code === "CONFIG" || error?.status === 401) {
            return "❌ Serviço de mídia ainda não configurado.";
        }
        if (error?.status === 403 || error?.status === 404) {
            return "❌ Mídia indisponível ou sem autorização atual.";
        }
        if (error?.status === 429) {
            return "⏳ Limite de processamento atingido. Tente novamente mais tarde.";
        }
        return "❌ Não consegui concluir a operação de mídia agora.";
    }

    async function search(ctx, render) {
        const query = (Array.isArray(ctx.args) ? ctx.args : []).join(" ").trim();
        if (!query || query.length > 200) {
            return reply(ctx, "🎵 Uso: " + ctx.prefix + "play nome da faixa (até 200 caracteres).");
        }
        if (!ctx.chat || !ctx.sender || !ctx.sock) {
            return reply(ctx, "❌ Contexto inválido.");
        }

        try {
            const client = clientFactory();
            const external = await client.youtubeMetadata(query);
            if (!external.length) return reply(ctx, "🎵 Nenhum resultado encontrado. Refine a pesquisa.");
            const first = external[0];
            const results = [{
                id: first.id, title: first.title, artist: first.artist,
                videoLink: first.link, thumbnail: first.thumbnail,
                duration_ms: first.duration_ms, formats: ["mp3"]
            }];

            const track = results[0];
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

            try {
                await render(ctx, track, types, token, results.length);
            } catch (error) {
                menus.delete(token);
                throw error;
            }
        } catch (error) {
            await reply(ctx, message(error));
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
        if (active >= maxActive) {
            return reply(ctx, "⏳ Já existe um processamento ativo. Tente novamente em instantes.");
        }

        // Consome o token antes de qualquer await para impedir downloads duplicados.
        menus.delete(token);
        active++;
        try {
            await reply(ctx, "⏳ Preparando a mídia...");
            const arquivo = await clientFactory().downloadAudio(menu.track.id);
            const titulo = String(arquivo.title || menu.track.title || "runner-media");
            const nomeSeguro = titulo
                .replace(/[\\/:*?"<>|\r\n\x00-\x1f]/g, "_")
                .slice(0, 100) || "runner-media";
            const format = arquivo.format || TYPES[type];
            const fileName = arquivo.fileName || nomeSeguro + "." + format;
            const payload = { mimetype: arquivo.mimetype, fileName };

            if (type === "document") {
                payload.document = arquivo.buffer;
                payload.caption = "📄 " + titulo;
            } else if (type === "audio") {
                payload.audio = arquivo.buffer;
                payload.ptt = false;
            } else {
                payload.video = arquivo.buffer;
                payload.caption = "🎬 " + titulo;
            }

            // A capa vem do mesmo resultado do yt-dlp que forneceu o MP3 baixado.
            if (arquivo.thumbnailUrl) {
                const artista = arquivo.artist || menu.track.artist || "Artista não informado";
                try {
                    await send(
                        ctx.sock,
                        ctx.chat,
                        {
                            image: { url: arquivo.thumbnailUrl },
                            caption: "🎵 " + titulo + " — " + artista + "\n🎼 YouTube"
                        },
                        ctx.message
                    );
                } catch (error) {
                    console.warn("[PLAY THUMBNAIL] Não consegui enviar a capa da faixa:", error);
                }
            }

            await send(ctx.sock, ctx.chat, payload, ctx.message);
        } catch (error) {
            await reply(ctx, message(error));
        } finally {
            active--;
        }
    }

    return { search, choose };
}

const flow = createFlow();
module.exports = { createFlow, flow };
