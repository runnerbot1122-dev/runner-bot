// src/commands/owner/console.js
const util = require("util");
const replyNYX = require("../../utils/replyNYX");

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

function obterTextoBruto(ctx) {
    if (typeof ctx.rawText === "string") return ctx.rawText;
    if (typeof ctx.text === "string") return ctx.text;
    if (typeof ctx.body === "string") return ctx.body;

    const m = ctx.m || ctx.msg || ctx.message;
    if (!m) return null;
    if (typeof m.text === "string") return m.text;
    if (typeof m.body === "string") return m.body;

    const msg = m.message || m;
    return (
        msg?.conversation ||
        msg?.extendedTextMessage?.text ||
        msg?.imageMessage?.caption ||
        msg?.videoMessage?.caption ||
        null
    );
}

function extrairCodigoDollar(ctx, textoBruto) {
    const cmdLower = (ctx.command || "").toLowerCase();

    if (ctx.prefix === "$" && (cmdLower === "console" || cmdLower === "eval")) {
        return (ctx.args || []).join(" ").trim();
    }

    if (typeof textoBruto === "string") {
        const t = textoBruto.trimStart();
        if (t.startsWith("$")) return t.slice(1).trim();
    }

    if (ctx.prefix === "$") {
        return [ctx.command, ...(ctx.args || [])]
            .filter(Boolean)
            .join(" ")
            .trim();
    }

    return "";
}

function extrairContextInfo(msg) {
    if (!msg || typeof msg !== "object") return null;
    return (
        msg.extendedTextMessage?.contextInfo ||
        msg.imageMessage?.contextInfo ||
        msg.videoMessage?.contextInfo ||
        msg.audioMessage?.contextInfo ||
        msg.documentMessage?.contextInfo ||
        msg.stickerMessage?.contextInfo ||
        msg.buttonsMessage?.contextInfo ||
        msg.templateMessage?.contextInfo ||
        msg.listMessage?.contextInfo ||
        msg.interactiveMessage?.contextInfo ||
        null
    );
}

function normalizarMensagem(m, ctx) {
    if (!m || typeof m !== "object") return {};

    if (!m.chat && ctx.chat) {
        try { m.chat = ctx.chat; } catch {}
    }

    if (m.quoted === undefined) {
        try {
            const contextInfo = extrairContextInfo(m.message);
            const quotedMsg = contextInfo?.quotedMessage;

            if (quotedMsg) {
                const firstKey = Object.keys(quotedMsg).find(
                    (k) => k !== "messageContextInfo"
                ) || Object.keys(quotedMsg)[0];

                const content = quotedMsg[firstKey] || {};

                m.quoted = {
                    ...content,
                    key: {
                        remoteJid: m.key?.remoteJid || ctx.chat,
                        participant: contextInfo.participant,
                        fromMe: Boolean(contextInfo.fromMe),
                        id: contextInfo.stanzaId,
                    },
                    mtype: firstKey,
                    from: contextInfo.participant || m.key?.remoteJid || ctx.chat,
                };
            }
        } catch {}
    }

    return m;
}

async function runEval(ctx, code) {
    const sock = ctx.sock;
    const m = normalizarMensagem(ctx.m || ctx.msg || ctx.message || {}, ctx);

    const reply = async (texto) => {
        if (typeof ctx.replyNYX === "function") {
            return ctx.replyNYX(texto, "bot");
        }
        return replyNYX(ctx, texto, "bot");
    };

    const start = Date.now();
    const logs = [];

    const sandboxConsole = {
        log: (...a) => { logs.push(util.format(...a)); },
        error: (...a) => { logs.push(util.format(...a)); },
        warn: (...a) => { logs.push(util.format(...a)); },
        info: (...a) => { logs.push(util.format(...a)); },
    };

    let result;
    let modoExpressao = false;

    try {
        try {
            const exprFn = new AsyncFunction(
                "sock", "m", "console", "require",
                `"use strict"; return (\n${code}\n);`
            );
            result = await exprFn(sock, m, sandboxConsole, require);
            modoExpressao = true;
        } catch (err) {
            if (!(err instanceof SyntaxError)) throw err;

            const blockFn = new AsyncFunction(
                "sock", "m", "console", "require",
                `"use strict";\n${code}`
            );
            result = await blockFn(sock, m, sandboxConsole, require);
        }
    } catch (err) {
        const elapsed = Date.now() - start;
        await reply(`*Error (${elapsed}ms)*\n\n${err.name}: ${err.message}`);
        throw err;
    }

    const elapsed = Date.now() - start;
    const partes = [];

    if (logs.length) partes.push(logs.join("\n"));
    if (result !== undefined) {
        partes.push(util.inspect(result, { depth: 4, colors: false }));
    }

    if (modoExpressao || partes.length > 0) {
        const texto =
            `*Result (${elapsed}ms)*` +
            (partes.length ? `\n\n${partes.join("\n")}` : "");
        await reply(texto);
    }

    return result;
}

module.exports = {
    name: ["console", "eval"],
    category: "owner",
    description: "Executa JavaScript no contexto Baileys do bot",

    execute: async (ctx) => {
        const bruto = obterTextoBruto(ctx);
        const code =
            extrairCodigoDollar(ctx, bruto) ||
            (ctx.args || []).join(" ").trim();

        if (!code) {
            const reply = typeof ctx.replyNYX === "function"
                ? ctx.replyNYX.bind(ctx)
                : (t) => replyNYX(ctx, t, "bot");
            return reply(`Uso: $ <código JS>\nEx: $ m.quoted`);
        }

        return runEval(ctx, code);
    },

    runEval,
    obterTextoBruto,
    extrairCodigoDollar,
    normalizarMensagem,
};
