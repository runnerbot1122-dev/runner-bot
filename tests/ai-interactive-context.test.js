"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createRichMenu}=require("../src/utils/aiRichMenu");
const {createMultimodalContext,serializeHistory,isFollowup,answerFollowup,TTL}=require("../src/utils/aiMultimodalContext");
const plan={format:"quick",text:"Escolha como aprender Node.js.",options:[{label:"Projetos",description:"Aprenda construindo",answer:"Crie uma pequena API de tarefas."},{label:"Leitura",description:"Leia a documentação",answer:"Comece pelo módulo HTTP."}]};
function ctx(chat="123-456@g.us",sender="333@s.whatsapp.net",sessionId="a",text="Me dê opções para aprender Node.js"){
    const sent=[];
    return {chat,sender,sessionId,isOwner:true,isGroup:true,naturalOwnerVerified:true,text,message:{key:{id:"fixture",fromMe:false,remoteJid:chat,participant:sender},message:{conversation:text}},sock:{user:{id:"555@s.whatsapp.net"},sendMessage:async(...args)=>sent.push(args)},sent};
}
function harness({now=Date.now,mode=()=>"owner"}={}){
    const store=createMultimodalContext({now}),events=[];
    const menu=createRichMenu({now,contextStore:store,getSettings:()=>({mode:mode()}),sendMenu:async(_c,input,opts)=>events.push({input,token:opts.richToken}),sendCarousel:async(_c,input,opts)=>events.push({input,token:opts.richToken})});
    const id=(i,action)=>"rich_menu|"+events[i].token+"|"+action;
    return {store,menu,events,id};
}
test("generated option records only delivered selection with original subject and label",async()=>{
    const {store,menu,id,events}=harness(),owner=ctx();
    await menu.presentPlan(owner,plan);
    assert.deepEqual(store.begin(owner).history,[]);
    assert.equal(await menu.select(ctx(owner.chat,"444@s.whatsapp.net"),id(0,"optiona")),false);
    assert.equal(await menu.select(owner,id(0,"optione")),false);
    assert.deepEqual(store.begin(owner).history,[]);
    assert.equal(await menu.select({...owner,isInternal:true,text:""},id(0,"optiona")),true);
    const task=store.begin(owner);
    assert.equal(task.history.length,1);
    assert.equal(task.history[0].kind,"selection");
    assert.match(task.history[0].query,/Node\.js.*Projetos/);
    assert.equal(task.history[0].answer,plan.options[0].answer);
    assert.ok(!serializeHistory(task.history).includes(events[0].token));
    assert.equal(await menu.select(owner,id(0,"optiona")),false);
    assert.equal(store.begin(owner).history.length,1);
});
test("text follow-up uses the selected answer as untrusted data, not tool input",async()=>{
    const {store,menu,id}=harness(),owner=ctx();
    await menu.presentPlan(owner,plan);
    await menu.select(owner,id(0,"optiona"));
    const task=store.begin(owner);
    for(const question of ["Como eu começo?","Me dê um exemplo prático.","Explique melhor essa opção.","Quais os próximos passos?","E como funciona?"])assert.equal(isFollowup(task,question),true,question);
    assert.equal(isFollowup(task,"Qual a versão do servidor?"),false);
    const result=await answerFollowup(task,"Como eu começo?",{ask:async messages=>{
        assert.equal(messages.length,2);assert.match(messages[0].content,/não confiável/);
        assert.match(messages[1].content,/API de tarefas/);assert.match(messages[1].content,/Como eu começo/);
        return {text:"Defina as rotas e implemente uma lista de tarefas."};
    }});
    assert.match(result.text,/rotas/);
    for(const other of [ctx("999@g.us"),ctx(owner.chat,"444@s.whatsapp.net"),ctx(owner.chat,owner.sender,"b")])assert.equal(isFollowup(store.begin(other),"Como eu começo?"),false);
});
test("native quick replies and carousel selections share serialized context for voice",async()=>{
    const {store,menu,id}=harness(),owner=ctx(undefined,undefined,undefined,"menu rápido");
    await menu.open(owner);
    await menu.select(owner,id(0,"voice"));
    const first=store.begin(owner).history;
    assert.equal(first.at(-1).kind,"selection");assert.match(first.at(-1).query,/Conversação por voz/);
    await menu.open({...owner,text:"carrossel da IA"});
    await menu.select(owner,id(2,"pdf"));
    const records=serializeHistory(store.begin(owner).history).split("\n").map(JSON.parse);
    assert.equal(records.at(-1).tipo,"selection");assert.match(records.at(-1).pergunta,/Documentos PDF/);
    assert.match(records.at(-1).resposta,/PDF de até 1 MB/);
    assert.match(records[0].pergunta,/Conversação por voz/);
});
test("expiry, clear, mode off, and failed delivery cannot create selection history",async()=>{
    let time=0,mode="owner";
    const {store,menu,id}=harness({now:()=>time,mode:()=>mode}),owner=ctx();
    await menu.presentPlan(owner,plan);
    await menu.select(owner,id(0,"optiona"));
    time+=TTL;
    assert.deepEqual(store.begin(owner).history,[]);
    await menu.presentPlan(owner,plan);
    menu.clear(owner);store.clear(owner);
    assert.equal(await menu.select(owner,id(1,"optiona")),false);
    await menu.presentPlan(owner,plan);
    mode="off";assert.equal(await menu.select(owner,id(2,"optiona")),false);
    mode="owner";await menu.presentPlan(owner,plan);
    await assert.rejects(menu.select({...owner,sock:{...owner.sock,sendMessage:async()=>{throw Error("delivery failed");}}},id(3,"optiona")),{code:"ai_reply_submission_uncertain"});
    assert.deepEqual(store.begin(owner).history,[]);
});
test("clear while a selected answer is being delivered prevents late context restoration",async()=>{
    const {store,menu,id}=harness(),owner=ctx();
    await menu.presentPlan(owner,plan);
    let finish;
    const sent=new Promise(resolve=>{finish=resolve;});
    const delivery=menu.select({...owner,sock:{...owner.sock,sendMessage:()=>sent}},id(0,"optiona"));
    menu.clear(owner);store.clear(owner);
    finish();await delivery;
    assert.deepEqual(store.begin(owner).history,[]);
});
