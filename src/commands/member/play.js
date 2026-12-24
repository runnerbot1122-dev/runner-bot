"use strict";

const {
    proto,
    generateWAMessageFromContent,
    prepareWAMessageMedia
} = require("@whiskeysockets/baileys");
const fonteNYX = require("../../utils/fonteNYX");
const sendNYX = require("../../utils/sendNYX");
const { flow } = require("../../utils/runnerMediaFlow");
const {
    prepareCoverHeader,
    loadVideoCover
} = require("../../utils/runnerMediaCover");

const LABEL = {
    document: "「🩸」ᴅᴏᴄᴜᴍᴇɴᴛᴏ",
    audio: "「🩸」ᴀᴜᴅɪᴏ",
    video: "「🩸」ᴠíᴅᴇᴏ"
};

const MAX_THUMBNAIL_BYTES = 8 * 1024 * 1024;

function criarBizNode() {
    return {
        tag: "biz",
        attrs: {
            actual_actors: "2",
            host_storage: "2",
            privacy_mode_ts: (Math.floor(Date.now() / 1000) - 77980457).toString()
        },
        content: [
            {
                tag: "interactive",
                attrs: { type: "native_flow", v: "1" },
                content: [{ tag: "native_flow", attrs: { v: "9", name: "mixed" } }]
            },
            { tag: "quality_control", attrs: { source_type: "third_party" } }
        ]
    };
}

function obterUrlThumbnail(track) {
    const candidatos = [
        track?.thumbnailUrl,
        track?.thumbnail,
        track?.coverUrl,
        track?.imageUrl,
        track?.artworkUrl,
        track?.album?.images?.[0],
        track?.images?.[0]
    ];

    for (const candidato of candidatos) {
        const valor = typeof candidato === "string"
            ? candidato
            : candidato?.url;
        if (!valor) continue;

        try {
            const url = new URL(valor);
            if (url.protocol === "https:" && !url.username && !url.password) {
                return url.toString();
            }
        } catch {
            // Ignora metadados de thumbnail que não sejam URLs válidas.
        }
    }

    return null;
}

async function carregarThumbnailDaFaixa(track, fallbackLink) {
    const thumbnailUrl = obterUrlThumbnail(track);

    if (thumbnailUrl) {
        try {
            const resposta = await fetch(thumbnailUrl, {
                signal: AbortSignal.timeout(10000)
            });
            const tipo = resposta.headers.get("content-type")
                ?.split(";", 1)[0]
                ?.trim()
                ?.toLowerCase();
            const tamanhoDeclarado = Number(resposta.headers.get("content-length"));

            if (
                resposta.ok &&
                tipo?.startsWith("image/") &&
                (!Number.isFinite(tamanhoDeclarado) || tamanhoDeclarado <= MAX_THUMBNAIL_BYTES)
            ) {
                const imagem = Buffer.from(await resposta.arrayBuffer());
                if (imagem.length > 0 && imagem.length <= MAX_THUMBNAIL_BYTES) {
                    return imagem;
                }
            }
        } catch (error) {
            console.warn("[PLAY THUMBNAIL] Não foi possível carregar a thumbnail da faixa:", error);
        }
    }

    const link = fallbackLink || track?.videoLink || track?.externalLink || track?.link;
    return link ? loadVideoCover(link) : null;
}

async function render(ctx, track, types, token, count) {
    const seconds = track.duration_ms == null
        ? null
        : Math.round(track.duration_ms / 1000);
    const duration = seconds === null
        ? "N/A"
        : Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
    const text = fonteNYX(
        "🎵 *E'z Mayoral AUDIO*\n\n📄 *Título:* " + track.title +
        "\n👤 *Autor:* " + track.artist +
        "\n⏱️ *Duração:* " + duration +
        "\n📁 *" + (track.videoLink || track.externalLink ? "YouTube" : "Biblioteca autorizada") + "*\n" +
        (count > 1 ? "Outras faixas encontradas: " + (count - 1) + ". Refine a pesquisa para selecioná-las.\n" : "") +
        "\nEscolha uma opção:"
    );

    // Mantém os mesmos botões, rótulos e IDs usados pela interface atual.
    const buttons = types.map(type =>
        proto.Message.InteractiveMessage.NativeFlowMessage.NativeFlowButton.create({
            name: "quick_reply",
            buttonParamsJson: JSON.stringify({
                display_text: LABEL[type],
                id: "play_" + type + "|" + token
            })
        })
    );

    const linkDaFaixa = track.videoLink || track.externalLink || track.link;
    const header = await prepareCoverHeader({
        trackId: track.id,
        load: () => carregarThumbnailDaFaixa(track, linkDaFaixa),
        upload: ctx.sock.waUploadToServer,
        prepareMedia: prepareWAMessageMedia,
        createHeader: value => proto.Message.InteractiveMessage.Header.create(value)
    });

    const interactiveMessage = proto.Message.InteractiveMessage.create({
        ...(header ? { header } : {}),
        body: proto.Message.InteractiveMessage.Body.create({ text }),
        footer: proto.Message.InteractiveMessage.Footer.create({
            text: fonteNYX("ᴇᴢ ᴅᴇᴠ")
        }),
        nativeFlowMessage: proto.Message.InteractiveMessage.NativeFlowMessage.create({
            buttons,
            messageParamsJson: "",
            messageVersion: 1
        })
    });

    const msg = generateWAMessageFromContent(
        ctx.chat,
        {
            viewOnceMessage: {
                message: {
                    messageContextInfo: {
                        deviceListMetadata: {},
                        deviceListMetadataVersion: 2
                    },
                    interactiveMessage
                }
            }
        },
        { userJid: ctx.sock.user.id, quoted: ctx.message }
    );

    const additionalNodes = [criarBizNode()];
    if (!ctx.chat.endsWith("@g.us")) {
        additionalNodes.unshift({ tag: "bot", attrs: { biz_bot: "1" } });
    }

    sendNYX.attachNewsletterContext(msg.message);
    await ctx.sock.relayMessage(ctx.chat, msg.message, {
        messageId: msg.key.id,
        additionalNodes
    });
}

async function renderPreview(ctx, track, caption) {
    const image = await carregarThumbnailDaFaixa(
        track,
        track?.videoLink || track?.externalLink || track?.link
    );
    if (!image) return false;

    await sendNYX.sendCommandReply(ctx, { image, caption });
    return true;
}

module.exports = {
    name: ["play", "song", "ytplay", "playmusic"],
    description: "Pesquisa faixas no YouTube e baixa áudio via youtubeAudio",
    execute: ctx => flow.search(ctx, render, renderPreview)
};
