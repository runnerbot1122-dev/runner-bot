"use strict";
// The transcript of a verified, ordinary owner voice note may invoke only
// deterministic local utility intents. It is never a fabricated text message,
// model-selected action, shell command or permission override.
const {allowedOwnerChat}=require("./aiOwnerChatAccess");
const {calculate}=require("./safeArithmetic");
const {resolveIntent}=require("./aiSemanticRouter");
const SAFE=new Set(["show_menu","show_ai_menu","bot_ping","roll_dice","flip_coin","calculate","multiplication_table","random_joke","random_phrase","random_advice","motivation"]);
const WORDS=Object.freeze({zero:0,um:1,uma:1,dois:2,duas:2,tres:3,quatro:4,cinco:5,seis:6,sete:7,oito:8,nove:9,dez:10,onze:11,doze:12,treze:13,catorze:14,quatorze:14,quinze:15,dezesseis:16,dezessete:17,dezoito:18,dezenove:19,vinte:20,trinta:30,quarenta:40,cinquenta:50,sessenta:60,setenta:70,oitenta:80,noventa:90,cem:100,mil:1000});
const call=(name,args={})=>({name,arguments:args});
function verifiedVoice(ctx){
 const m=ctx?.message?.message,k=ctx?.message?.key;
 if(ctx?.naturalOwnerVerified!==true||!allowedOwnerChat(ctx)||ctx.isCommand||ctx.isInternal||k?.fromMe!==false||k.remoteJid!==ctx.chat||typeof k.id!=="string"||!k.id||k.id.length>128)return false;
 if(ctx.isGroup?k.participant!==ctx.sender:ctx.sender!==ctx.chat)return false;
 if(!m||Object.keys(m).some(key=>!["audioMessage","messageContextInfo"].includes(key)))return false;
 const a=m.audioMessage,i=a?.contextInfo;
 return a?.ptt===true&&a.viewOnce!==true&&!i?.expiration&&!i?.ephemeralSettingTimestamp&&!i?.quotedMessage&&!i?.stanzaId&&!i?.isForwarded&&!i?.forwardingScore;
}
function normalize(text,botName){
 if(typeof text!=="string"||text.length>350||/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(text))return "";
 const norm=s=>String(s||"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[ \t]+/g," ").trim();
 let s=norm(text).replace(/^(?:ei|oi|opa|fala)[ ,!:]+/,"");
 const name=norm(botName);
 if(name&&s.startsWith(name)&&/^[ ,!:]/.test(s.slice(name.length)))s=s.slice(name.length).replace(/^[ ,!:]+/,"");
 s=s.replace(/^por favor[, ]+/,"").replace(/[.!?]+$/,"").replace(/(?:,? por favor| pra mim| para mim)$/,"").trim();
 if(/\b(?:nao|nunca|jamais|exemplo|simule|finja|hipotetico|se voce|se vc)\b/.test(s)||/[{}\x60"';<>]/.test(s))return "";
 return s;
}
function spokenMath(raw){
 let s=raw.replace(/\b(?:multiplicado por|vezes)\b/g,"*").replace(/\bdividido por\b/g,"/").replace(/\bmais\b/g,"+").replace(/\bmenos\b/g,"-");
 s=s.replace(/\b(vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa) e (um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove)\b/g,(_,a,b)=>String(WORDS[a]+WORDS[b]));
 s=s.replace(/\b[a-z]+\b/g,w=>Object.hasOwn(WORDS,w)?String(WORDS[w]):w);
 if(!/^[0-9.,+\-*/×÷() ]+$/.test(s)||s.length>240)return null;
 try{calculate(s);return s.trim();}catch{return null;}
}
function one(s){
 let m=/^(?:calcule|calcula|quanto e|quanto da)\s+(.+)$/.exec(s);
 if(m){const expression=spokenMath(m[1]);return expression?call("calculate",{expression}):null;}
 m=/^(?:mostre|mostra|gere|gera|faca|faz|me de) (?:a )?tabuada (?:do|de) (.+)$/.exec(s);
 if(m){
  const number=spokenMath(m[1]);
  return number&&/^-?\d{1,4}$/.test(number)&&Math.abs(Number(number))<=1000?call("multiplication_table",{number}):null;
 }
 const rules=[
  [/^(?:mostre|mostra|abra|abre|envie|manda) (?:o |seu )?menu(?: principal)?$/,"show_menu"],
  [/^(?:mostre|mostra|abra|abre) (?:o )?menu (?:da ia|de inteligencia artificial)$/,"show_ai_menu"],
  [/^(?:jogue|joga|lance|lanca) (?:uma |a )?moeda$/,"flip_coin"],
  [/^(?:jogue|joga) cara ou coroa$/,"flip_coin"],
  [/^(?:me )?(?:conte|conta|mande|manda) (?:uma )?piada$/,"random_joke"],
  [/^(?:me )?(?:mande|manda|envie|de) (?:uma )?frase motivacional$/,"random_phrase"]
 ];
 for(const [pattern,name] of rules)if(pattern.test(s))return call(name);
 const alias=/^(?:execute|executa|rode|use) (?:o )?comando (ping|menu|menuia|dado|caraoucoroa|piada|frase|conselho|motivacao)$/.exec(s);
 if(alias)return call({ping:"bot_ping",menu:"show_menu",menuia:"show_ai_menu",dado:"roll_dice",caraoucoroa:"flip_coin",piada:"random_joke",frase:"random_phrase",conselho:"random_advice",motivacao:"motivation"}[alias[1]]);
 const direct=resolveIntent(s);
 return direct&&SAFE.has(direct.name)?direct:null;
}
function resolveSpoken(ctx,transcript,botName=""){
 if(!verifiedVoice(ctx))return null;
 const s=normalize(transcript,botName);
 if(!s)return null;
 const segments=s.split(/(?:,?\s+e (?:depois|entao)\s+|,\s*(?:depois|entao)\s+)/);
 if(segments.length>require("./aiNativeCommandSequence").MAX_STEPS)return null;
 const steps=segments.map(one);
 if(steps.some(x=>!x)||new Set(steps.map(x=>JSON.stringify(x))).size!==steps.length)return null;
 return steps;
}
// Read-only task status uses the same verified voice boundary as commands.
function spokenTaskStatus(ctx,transcript,botName=""){
 if(!verifiedVoice(ctx))return false;
 const text=normalize(transcript,botName);
 return Boolean(text&&require("./aiTaskLedger").isTaskStatus(text));
}
module.exports={verifiedVoice,spokenMath,resolveSpoken,spokenTaskStatus};
