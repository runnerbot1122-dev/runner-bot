const test = require("node:test");
const assert = require("node:assert/strict");
const { cleanText, ask } = require("../src/utils/aiProviders");
const { setMode, getMode, clearMode, clearHistory, getHistoryInfo } = require("../src/utils/aiConversation");

test("cleanText remove nulos, espaços e limita a saída", () => {
    assert.equal(cleanText("  oi\u0000  "), "oi");
    assert.equal(cleanText(null), "");
});

test("modo contínuo expira e pode ser limpo por chat, usuário e sessão", () => {
    const ctx = {chat:"chat-teste@g.us", sender:"sender-teste@s.whatsapp.net", sessionId:"test-bot-1"};
    const otherSession = {...ctx, sessionId:"test-bot-2"};
    const otherUser = {...ctx, sender:"other-user@s.whatsapp.net"};
    const otherChat = {...ctx, chat:"other-chat@g.us"};
    const originalNow = Date.now;
    let now = originalNow();
    Date.now = () => now;
    try {
        setMode(ctx, "groq");
        assert.equal(getMode(ctx).provider, "groq");
        for (const other of [otherSession, otherUser, otherChat]) assert.equal(getMode(other), null);
        now += 10 * 60 * 1000;
        assert.equal(getMode(ctx), null);
        setMode(ctx, "groq");
        setMode(otherSession, "gemini");
        clearMode(ctx);
        assert.equal(getMode(ctx), null);
        assert.equal(getMode(otherSession).provider, "gemini");
    } finally {
        clearMode(ctx);
        clearMode(otherSession);
        Date.now = originalNow;
    }
});

test("limpeza do histórico não desativa o modo contínuo", () => {
    const ctx = {chat:"chat-historico@g.us", sender:"sender-historico@s.whatsapp.net", sessionId:"test-bot-1"};
    setMode(ctx, "gemini");
    try {
        assert.deepEqual(getHistoryInfo(ctx), {messages:0, enabled:false});
        clearHistory(ctx);
        assert.deepEqual(getHistoryInfo(ctx), {messages:0, enabled:false});
        assert.equal(getMode(ctx).provider, "gemini");
    } finally { clearMode(ctx); }
});

test("modo contínuo recusa contexto sem sessão identificada", () => {
    const ctx = {chat:"chat-teste@g.us", sender:"sender-teste@s.whatsapp.net"};
    assert.throws(()=>setMode(ctx,"gemini"), /Invalid conversation identity/);
});
test("provedor sem chave retorna erro de configuração sem rede", async () => {
    const original = process.env.GROQ_API_KEY;
    delete process.env.GROQ_API_KEY;
    await assert.rejects(() => ask("groq", []), (error) => error.code === "not_configured");
    if (original !== undefined) process.env.GROQ_API_KEY = original;
});
