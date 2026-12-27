"use strict";
const {calculate}=require("./safeArithmetic");
const {validateResult}=require("./aiToolResult");
const {decimal}=require("./aiPlanDependencies");
// Explicit arithmetic follow-up only. Never infer the value from free-form chat,
// older unrelated tasks, quoted payloads or provider output.
function resultFollowup(text){
 if(typeof text!=="string"||text.length>400||/[\u0000-\u001f\u007f-\u009f]/u.test(text))return null;
 const s=text.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().trim().replace(/[?!]+$/,"").replace(/\.$/,"").trim().replace(/^(?:e |agora |entao )+/,"");
 const value="(?:o )?(?:ultimo resultado|resultado (?:anterior|da ultima tarefa))";
 const number="([+-]?(?:\\d+(?:[.,]\\d+)?|[.,]\\d+))";
 const patterns=[
 [new RegExp("^(?:multiplique|multiplica|multiplicar) "+value+" por "+number+"$"),"*"],
 [new RegExp("^(?:divida|divide|dividir) "+value+" por "+number+"$"),"/"],
 [new RegExp("^(?:some|soma|somar|adicione|adiciona) "+number+" ao (?:ultimo resultado|resultado anterior|resultado da ultima tarefa)$"),"+"],
 [new RegExp("^(?:subtraia|subtrai|subtrair) "+number+" do (?:ultimo resultado|resultado anterior|resultado da ultima tarefa)$"),"-"]
 ];
 for(const [pattern,op] of patterns){
  const match=pattern.exec(s);
  if(match)return {op,operand:match[1]};
 }
 const simple=new RegExp("^(?:calcule |calcula )?(?:o )?(dobro|triplo) d(?:o ultimo resultado|o resultado anterior|o resultado da ultima tarefa)$").exec(s);
 if(simple)return {op:"*",operand:simple[1]==="dobro"?"2":"3"};
 const expression=new RegExp("^(?:calcule|calcula|calcular) "+value+"\\s*([+*/×÷-])\\s*"+number+"$").exec(s);
 if(expression)return {op:expression[1],operand:expression[2]};
 return null;
}
function resolveFollowup(intent,task){
 if(task?.state!=="completed")return null;
 const last=task.steps?.at(-1);
 if(last?.status!=="completed"||!["calculate","roll_dice"].includes(last.name))return null;
 const result=validateResult(last.name,last.result);
 if(!result||typeof result.value!=="number")return null;
 const expression="("+decimal(result.value)+") "+intent.op+" ("+intent.operand+")";
 calculate(expression);
 return {name:"calculate",arguments:{expression}};
}
module.exports={resultFollowup,resolveFollowup};
