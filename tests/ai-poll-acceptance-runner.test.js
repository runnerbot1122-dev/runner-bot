"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const baileys=require("@whiskeysockets/baileys");
const {runAcceptance,acceptanceConfig}=require("../src/utils/aiPollAcceptanceRunner");
const {checkInvocation}=require("../scripts/ai-poll-live-acceptance");
const account="11111111111",recipient="22222222222",chat=recipient+"@s.whatsapp.net";
const now=()=>Date.parse("2026-12-07T21:00:00.000Z");
const codec=baileys.proto.Message.PollCreationMessage;
function fixture({linked=account,answers=[],relayResult,open=true}={}){
    const prompts=[],events=[],sends=[];
    let connects=0,closes=0;
    const options={baileys,account,recipient,now,
        async ask(prompt){prompts.push(prompt);return answers.shift()||"";},
        report:event=>events.push(event),
        async connect({getMessage}){
            connects++;
            return {socket:{user:{id:linked+":1@s.whatsapp.net"},
                async relayMessage(jid,message,opts){
                    const stored=await getMessage({id:opts.messageId,remoteJid:jid,fromMe:true});
                    assert.ok(stored);
                    assert.deepEqual(baileys.proto.Message.encode(stored).finish(),baileys.proto.Message.encode(message).finish());
                    assert.equal(await getMessage({id:opts.messageId,remoteJid:"33333333333@s.whatsapp.net",fromMe:true}),undefined);
                    sends.push({jid,message,opts});
                    return relayResult?relayResult(opts):opts.messageId;
                }},
                isOpen:()=>open,async close(){closes++;}};
        }};
    return {options,prompts,events,sends,counts:()=>({connects,closes})};
}
test("manual CLI rejects CI, Railway, noninteractive execution and invalid accounts",()=>{
    const tty={isTTY:true};
    assert.doesNotThrow(()=>checkInvocation(["--isolated-test"],{},tty,tty));
    for(const [argv,env,input,output] of [[[],{},tty,tty],[["--isolated-test"],{CI:"true"},tty,tty],[["--isolated-test"],{RAILWAY_PROJECT_ID:"x"},tty,tty],[["--isolated-test"],{}, {},tty],[["--isolated-test"],{},tty,{}]]){
        assert.throws(()=>checkInvocation(argv,env,input,output),/interactive_test_terminal_required/);
    }
    for(const pair of [[account,account],["bad",recipient],[account,recipient+"@s.whatsapp.net"]])assert.throws(()=>acceptanceConfig(...pair),/invalid_test_accounts/);
});
test("no account is connected without explicit consent",async()=>{
    const f=fixture({answers:["não"]}),original=codec.encode;
    assert.deepEqual(await runAcceptance(f.options),{status:"cancelled",submitted:0});
    assert.deepEqual(f.counts(),{connects:0,closes:0});
    assert.equal(codec.encode,original);
});
test("wrong linked account or disconnected session never submits and always closes",async()=>{
    for(const config of [{linked:"33333333333"},{open:false}]){
        const f=fixture({...config,answers:["ACEITO TESTE ISOLADO"]}),original=codec.encode;
        await assert.rejects(runAcceptance(f.options),/test_account_mismatch_or_disconnected/);
        assert.deepEqual(f.counts(),{connects:1,closes:1});
        assert.equal(f.sends.length,0);
        assert.equal(codec.encode,original);
    }
});
test("two separately confirmed synthetic polls preserve settings and report only unverified submission",async()=>{
    const f=fixture({answers:["ACEITO TESTE ISOLADO","ENVIAR TESTE 1","ENVIAR TESTE 2","ENCERRAR"]}),original=codec.encode;
    assert.deepEqual(await runAcceptance(f.options),{status:"submitted_unverified",submitted:2});
    assert.deepEqual(f.counts(),{connects:1,closes:1});
    assert.equal(codec.encode,original);
    assert.equal(f.sends.length,2);
    const a=f.sends[0].message.pollCreationMessageV3,b=f.sends[1].message.pollCreationMessage;
    assert.equal(a.selectableOptionsCount,1);
    assert.equal(a.hideParticipantName,false);
    assert.equal(a.allowAddOption,true);
    assert.equal(b.selectableOptionsCount,2);
    assert.equal(b.hideParticipantName,true);
    assert.equal(b.allowAddOption,false);
    for(const p of [a,b])assert.equal(p.endTime,now()+300000);
    assert.ok(f.sends.every(s=>s.jid===chat));
    assert.equal(f.events.filter(e=>e.kind==="submitted"&&e.delivery==="not_verified").length,2);
});
test("cancelled second test and uncertain first relay never cause an extra submission",async()=>{
    const f=fixture({answers:["ACEITO TESTE ISOLADO","ENVIAR TESTE 1","não","ENCERRAR"]});
    assert.deepEqual(await runAcceptance(f.options),{status:"submitted_unverified",submitted:1});
    assert.equal(f.sends.length,1);
    const g=fixture({answers:["ACEITO TESTE ISOLADO","ENVIAR TESTE 1","ENVIAR TESTE 2"],relayResult:()=>undefined});
    await assert.rejects(runAcceptance(g.options),/submission_unconfirmed/);
    assert.equal(g.sends.length,1);
    assert.equal(g.events.filter(e=>e.kind==="submitted").length,0);
    assert.deepEqual(g.counts(),{connects:1,closes:1});
});
test("timed out submission closes without retry",async()=>{
    const f=fixture({answers:["ACEITO TESTE ISOLADO","ENVIAR TESTE 1","ENVIAR TESTE 2"],relayResult:()=>new Promise(()=>{})});
    f.options.sendTimeoutMs=50;
    await assert.rejects(runAcceptance(f.options),/submission_unconfirmed/);
    assert.equal(f.sends.length,1);
    assert.deepEqual(f.counts(),{connects:1,closes:1});
});
