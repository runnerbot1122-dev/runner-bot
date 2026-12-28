"use strict";
// Only reviewed local utility plans are recoverable. Store no prompt, arbitrary
// text arguments, raw outputs, paths, credentials or external operation targets.
const {dependencySpec}=require("./aiPlanDependencies");
const {calculate}=require("./safeArithmetic");
const TTL=5*60*1000;
const NO_ARGS=new Set(["show_menu","show_ai_menu","bot_ping","roll_dice","flip_coin","random_joke","random_phrase","random_advice","motivation"]);
function recognizesResume(text){
 if(typeof text!=="string"||text.length>160)return false;
 const s=text.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().trim().replace(/[?!.]+$/,"");
 return /^(?:retome|retoma|continue|continua|prossiga com) (?:a tarefa|a ultima tarefa|a tarefa interrompida|as etapas pendentes|a execucao pendente)$/.test(s);
}
function recoverablePlan(steps){
 if(!Array.isArray(steps)||steps.length<1||steps.length>6)return false;
 return steps.every((s,i)=>{
  if(!s||Object.getPrototypeOf(s)!==Object.prototype||Object.keys(s).length!==2||!Object.hasOwn(s,"name")||!Object.hasOwn(s,"arguments")||!s.arguments||Object.getPrototypeOf(s.arguments)!==Object.prototype)return false;
  const a=s.arguments,keys=Object.keys(a);
  if(NO_ARGS.has(s.name))return keys.length===0;
  if(s.name==="multiplication_table")return keys.length===1&&typeof a.number==="string"&&/^[-+]?\d{1,4}$/.test(a.number)&&Math.abs(Number(a.number))<=1000;
  if(s.name!=="calculate"||keys.length!==1||typeof a.expression!=="string"||a.expression.length>240)return false;
  try{if(!dependencySpec(s,steps,i))calculate(a.expression);return true;}catch{return false;}
 });
}
module.exports={recognizesResume,recoverablePlan,TTL};
