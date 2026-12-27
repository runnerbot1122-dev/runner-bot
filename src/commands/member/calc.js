const replyNYX=require("../../utils/replyNYX");
const {calculate}=require("../../utils/safeArithmetic");
module.exports={
 name:["calc","calcular","conta"],
 description:"Calculadora matemática",
 execute:async ctx=>{
  const expressao=ctx.args.join(" ");
  if(!expressao){
   await replyNYX(ctx,"🧮 *CALCULADORA*\n\nUso: *"+ctx.prefix+"calc 15 * 4 + 10*\n\nOperadores: +, -, *, / e parênteses.","bot");
   return {ok:false};
  }
  let resultado;
  try{resultado=calculate(expressao);}catch{
   await replyNYX(ctx,"❌ Conta inválida ou resultado fora do limite. Confira a expressão e não divida por zero.","bot");
   return {ok:false};
  }
  try{await ctx.react("🧮");}catch{}
  await replyNYX(ctx,"🧮 *RESULTADO*\n\n📝 Conta: "+expressao+"\n✅ Resultado: *"+resultado+"*","bot");
  return {ok:true,agentResult:{kind:"number",value:resultado}};
 }
};
