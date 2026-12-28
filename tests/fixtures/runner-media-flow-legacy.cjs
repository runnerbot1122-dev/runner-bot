// Historical contract fixture from 64e63be; not imported by production.
"use strict";

const { randomUUID } = require("node:crypto");
const { createClient } = require("../../src/utils/runnerMediaClient");
const { buscarEBaixarAudio } = require("../../src/utils/youtubeAudio");

const TYPES = { audio: "mp3", document: "mp3", video: "mp4" };
const TOKEN = /^[a-f0-9]{32}$/;

async function baixarAudioExterno(link) {
    const faixa = await buscarEBaixarAudio(link);
    if (!faixa || !Buffer.isBuffer(faixa.audioBuffer) || faixa.audioBuffer.length === 0) {
        throw Object.assign(new Error("O serviço não retornou um MP3 válido"), {
            code: "PLAY_MP3_INVALID"
        });
    }

    return {
        buffer: faixa.audioBuffer,
        format: "mp3",
        mimetype: "audio/mpeg",
        fileName: faixa.fileName,
        title: faixa.title,
        artist: faixa.artist,
        thumbnailUrl: faixa.thumbnailUrl
    };
}

function authorizedExternal(link) {
    const match = typeof link === "string" && /^https:\/\/www\.youtube\.com\/watch\?v=([A-Za-z0-9_-]{11})$/.exec(link);
    return Boolean(match && String(process.env.RUNNER_MEDIA_AUTHORIZED_VIDEO_IDS || "").split(/[\s,]+/).includes(match[1]));
}

async function searchDirectYoutube(query) {
    const result = await require("yt-search")(query);
    const first = result?.videos?.[0];
    if (!first || !/^[A-Za-z0-9_-]{11}$/.test(first.videoId)) return null;
    return {
        title: String(first.title || "YouTube").slice(0, 250),
        artist: String(first.author?.name || "").slice(0, 150),
        link: "https://www.youtube.com/watch?v=" + first.videoId,
        duration_ms: Number.isFinite(first.seconds) ? first.seconds * 1000 : null
    };
}

function createFlow({
    clientFactory = createClient,
    directYtdlpEnabled = process.env.RUNNER_MEDIA_DIRECT_YTDLP === "true",
    searchDirect = searchDirectYoutube,
    logger = console,
    onDemandEnabled = process.env.RUNNER_MEDIA_ON_DEMAND === "true",
    externalAudioEnabled = process.env.RUNNER_MEDIA_EXTERNAL_AUDIO_ENABLED === "true",
    authorizeExternal = authorizedExternal,
    downloadExternal = baixarAudioExterno,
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

    function diagnostic(stage, error) {
        const code = typeof error?.code === "string" && /^[A-Z0-9_]{1,60}$/.test(error.code) ? error.code : "UNKNOWN";
        const status = Number.isInteger(error?.status) && error.status >= 100 && error.status <= 599 ? error.status : "-";
        logger?.warn?.("[PLAY] stage=" + stage + " code=" + code + " status=" + status);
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

    async function search(ctx, render, renderPreview) {
        const query = (Array.isArray(ctx.args) ? ctx.args : []).join(" ").trim();
        if (!query || query.length > 200) {
            return reply(ctx, "🎵 Uso: " + ctx.prefix + "play nome da faixa (até 200 caracteres).");
        }
        if (!ctx.chat || !ctx.sender || !ctx.sock) {
            return reply(ctx, "❌ Contexto inválido.");
        }

        try {
            let results = [];
            if (directYtdlpEnabled) {
                if (!externalAudioEnabled) {
                    diagnostic("direct_config", {code:"EXTERNAL_AUDIO_DISABLED"});
                    return reply(ctx, "❌ Download local por yt-dlp desativado na configuração.");
                }
                const first = await searchDirect(query);
                if (!first || !/^https:\/\/www\.youtube\.com\/watch\?v=[A-Za-z0-9_-]{11}$/.test(first.link)) {
                    diagnostic("direct_search", {code:"NO_RESULT"});
                    return reply(ctx, "Nenhum resultado encontrado no YouTube.");
                }
                if (!await authorizeExternal(first.link)) {
                    diagnostic("direct_authorization", {code:"UNAPPROVED_VIDEO"});
                    const caption = "🎵 Resultado de pesquisa no YouTube:\n" + first.title + "\n" + first.link + "\n\nEnvio disponível para conteúdo com autorização de download.";
                    if (typeof renderPreview === "function") {
                        try { if (await renderPreview(ctx, first, caption)) return; } catch {}
                    }
                    return reply(ctx, caption);
                }
                results = [{...first, externalLink:first.link, formats:["mp3"]}];
            } else {
            const client = clientFactory();
            let external = [], acquisitionUnavailable = false;
            async function discover() {
                try {
                    return typeof client.youtubeMetadata === "function" ? await client.youtubeMetadata(query) : [];
                } catch { return []; }
            }

            // On-demand mode resolves only the first catalog result; do not substitute unrelated cached media.
            if (onDemandEnabled) {
                await reply(ctx, "🔎 Buscando a faixa no serviço de mídia...");
                external = await discover();
            }
            if (!external.length) {
                results = await client.search(query);
                if (!results.length && onDemandEnabled && typeof client.resolveQuery === "function") {
                    try { results = await client.resolveQuery(query); }
                    catch (error) {
                        if (error.status !== 503) throw error;
                        acquisitionUnavailable = true;
                    }
                }
                if (!results.length && !onDemandEnabled) external = await discover();
            }

            if (!results.length && external.length) {
                const first = external[0];
                let unavailable = onDemandEnabled ? "Áudio indisponível para envio." : "O arquivo não está disponível para envio pelo bot.";
                if (typeof client.resolveExternal === "function") {
                    try {
                        results = (await client.resolveExternal(first.link)).map(track => ({ ...track, videoLink: first.link }));
                    } catch (error) {
                        if (error.code === "UNMAPPED_VIDEO") {
                            if (!onDemandEnabled && externalAudioEnabled) {
                                if (await authorizeExternal(first.link)) {
                                    results = [{ title: first.title, artist: first.artist, externalLink: first.link, formats: ["mp3"] }];
                                } else {
                                    unavailable = "O resultado não possui autorização para envio.";
                                }
                            } else if (!onDemandEnabled) {
                                unavailable = "O download de áudio externo está desativado neste bot.";
                            }
                        } else if (error.status === 503 && onDemandEnabled) {
                            unavailable = "O serviço de mídia está temporariamente indisponível.";
                        } else if (error.status !== 404) {
                            throw error;
                        }
                    }
                }
                if (!results.length) {
                    const caption = "🎵 Resultado de pesquisa no YouTube:\n" + first.title +
                        (first.artist ? " — " + first.artist : "") + "\n" + first.link + "\n\n" + unavailable;
                    if (typeof renderPreview === "function") {
                        try { if (await renderPreview(ctx, first, caption)) return; } catch {}
                    }
                    return reply(ctx, caption);
                }
            }
            if (!results.length) {
                let suggestions = [];
                try { suggestions = await client.metadata(query); } catch {}
                const lines = (onDemandEnabled ? suggestions.slice(0, 1) : suggestions).map(track =>
                    "• " + track.title + (track.artist ? " — " + track.artist : "")
                );
                return reply(ctx,
                    (acquisitionUnavailable ? "O serviço de mídia está temporariamente indisponível." :
                    "Nenhum arquivo autorizado disponível na biblioteca. A pesquisa de metadados não fornece áudio.") +
                    (lines.length ? "\n\nResultados de catálogo:\n" + lines.join("\n") : "")
                );
            }

            }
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
            diagnostic("search", error);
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
            if (menu.track.externalLink && (!externalAudioEnabled || (!directYtdlpEnabled && onDemandEnabled) || !(await authorizeExternal(menu.track.externalLink)))) {
                return await reply(ctx, "❌ Mídia indisponível ou sem autorização atual.");
            }
            await reply(ctx, "⏳ Preparando a mídia...");
            const arquivo = menu.track.externalLink
                ? await downloadExternal(menu.track.externalLink)
                : await clientFactory().convert(menu.track.id, TYPES[type]);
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
            diagnostic("delivery", error);
            await reply(ctx, message(error));
        } finally {
            active--;
        }
    }

    return { search, choose };
}

// O comando play usa a pesquisa do YouTube e o downloader local youtubeAudio.
// A biblioteca do Runner Media Engine continua disponível para fluxos que
// criarem explicitamente uma instância própria de createFlow().
const flow = createFlow({
    directYtdlpEnabled: true,
    externalAudioEnabled: true,
    authorizeExternal: () => true
});
module.exports = { createFlow, flow };
