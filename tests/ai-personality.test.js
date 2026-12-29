"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { STYLES, normalizeStyle, buildSystemPrompt, createPersonalityStore } = require("../src/utils/aiPersonality");
function fixture(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "personality-test-"));
    t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
    return path.join(dir, "settings.json");
}
test("six modes and accented aliases", () => {
    assert.equal(Object.keys(STYLES).length, 6);
    assert.equal(normalizeStyle("  SARCÁSTICO "), "sarcastico");
    assert.equal(normalizeStyle("developer"), null);
    assert.equal(normalizeStyle("__proto__"), null);
});
test("dynamic identity and common safety rules across modes", () => {
    for (const mode of Object.keys(STYLES)) {
        const prompt = buildSystemPrompt(mode, "Nome de teste");
        assert.match(prompt, /Nome de teste/);
        assert.ok(prompt.includes(STYLES[mode]));
        assert.match(prompt, /nunca a segurança, a precisão ou as permissões/);
        assert.match(prompt, /sem um resultado real/);
        assert.ok(!buildSystemPrompt(mode,"Outro nome").includes("Nome de teste"));
    }
});
test("persistent choices isolated by chat and sender", t => {
    const file = fixture(t), first = createPersonalityStore(file);
    assert.equal(first.get("chat1","user1"), "adaptativo");
    first.set("chat1","user1","sarcastico");
    first.set("chat1","user2","profissional");
    const reopened = createPersonalityStore(file);
    assert.equal(reopened.get("chat1","user1"), "sarcastico");
    assert.equal(reopened.get("chat1","user2"), "profissional");
    assert.equal(reopened.get("chat2","user1"), "adaptativo");
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    const raw = fs.readFileSync(file,"utf8");
    assert.ok(!raw.includes("user1") && !raw.includes("chat1"));
    reopened.set("chat1","user1","adaptativo");
    assert.equal(createPersonalityStore(file).get("chat1","user1"), "adaptativo");
    assert.equal(reopened.get("chat1","user2"), "profissional");
});
test("invalid style, identity and corrupted storage are rejected without overwriting data", t => {
    const file = fixture(t), store = createPersonalityStore(file);
    assert.throws(() => store.set("c","s","desenvolvedor"), /Unknown personality/);
    assert.throws(() => store.set("","s","frio"), /Invalid conversation identity/);
    fs.writeFileSync(file, "{invalid");
    assert.throws(() => store.set("c","s","frio"));
    assert.equal(fs.readFileSync(file,"utf8"), "{invalid");
});

test("default personality matches requested informal adaptive high-humor behavior", () => {
    const prompt = buildSystemPrompt(undefined, "Bot");
    for (const phrase of ["inteligente", "sarcástico", "debochado", "Humor alto", "linguagem informal", "gírias", "abreviações", "interlocutor", "suspenda o deboche"]) assert.ok(prompt.includes(phrase), phrase);
    const professional = buildSystemPrompt("profissional", "Bot");
    assert.match(professional, /técnico, preciso/);
    assert.doesNotMatch(professional, /Humor alto/);
});

test("adaptive conversation uses short contextual examples without forcing slang in professional mode",()=>{
    const adaptive=buildSystemPrompt("adaptativo","Bot");
    assert.match(adaptive,/uma ou duas frases curtas/);
    assert.match(adaptive,/Não termine toda mensagem com pergunta/);
    assert.match(adaptive,/exemplos de ritmo, não frases fixas/);
    assert.match(adaptive,/ações realmente realizadas/);
    const professional=buildSystemPrompt("profissional","Bot");
    assert.doesNotMatch(professional,/Tô sim kkkkk/);
    assert.match(professional,/sem um resultado real/);
});

test("social profile recognizes addressed Brazilian greetings and presence checks without swallowing task continuations",()=>{
 const {socialProfile,isSocialTurn}=require("../src/utils/aiReasoningProfile");
 for(const [text,kind] of [["Ei Bot Alpha, tá vivo?","presence"],["Bot Alpha, vc tá aí?","presence"],["Salve!","greeting"],["Opa, tudo certo?","check_in"],["E aí, beleza?","check_in"],["Boa noite!","time_greeting"],["valeu","thanks"],["KKKK","laughter"]]){
  assert.equal(socialProfile(text,"Bot Alpha")?.kind,kind,text);
  assert.equal(isSocialTurn(text,"Bot Alpha"),true,text);
 }
 for(const text of ["e aí?","fala aí","beleza","tudo certo","ok","sim","prossiga","ping","tá aí o resultado?","salve o arquivo","oi, execute ping","Bot Alpha, tá vivo? execute ping","Outro bot, tá vivo?","oi\nmenu","oi\u202e"]){
  assert.equal(isSocialTurn(text,"Bot Alpha"),false,text);
 }
});
test("local recovery adapts to intent and personality without suggesting an operation occurred",()=>{
 const {socialRecovery}=require("../src/utils/aiResponseRecovery");
 const failure={code:"timeout",message:"private-fixture"};
 for(const style of Object.keys(STYLES)){
  const text=socialRecovery(failure,"Ei Bot Alpha, tá vivo?",style,"Bot Alpha");
  assert.match(text,/local/);
  assert.doesNotMatch(text,/private-fixture|ping:|executad[oa]/i);
  assert.equal(socialRecovery(failure,"prossiga",style,"Bot Alpha"),null);
  assert.equal(socialRecovery({code:"ai_reply_submission_uncertain"},"oi",style),null);
 }
 assert.match(socialRecovery(failure,"tá vivo?","adaptativo"),/^Tô por aqui!/);
 assert.match(socialRecovery(failure,"tá vivo?","profissional"),/^Estou respondendo pelo modo local/);
 assert.match(socialRecovery(failure,"Boa tarde!","natural"),/^Boa tarde!/);
 assert.match(socialRecovery(failure,"Oi, tudo bem?","natural"),/^Opa! Tô por aqui/);
});
