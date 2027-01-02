"use strict";
const {calculate,validateSyntax}=require("./safeArithmetic");
const {validateResult}=require("./aiToolResult");
// $1 ... $12 identify numeric results within this plan only, never previous
// chat messages, environment variables, file paths or arbitrary tool output.
const SOURCES=new Set(["calculate","roll_dice","choose_option","query_weather","bot_ping","movie_details"]);
function dependencySpec(step,steps,index){
 if(step?.name!=="calculate"||typeof step.arguments?.expression!=="string"||!step.arguments.expression.includes("$"))return null;
 const args=step.arguments,expression=args.expression;
 if(Object.keys(args).length!==1||expression.length>240)throw Error("invalid_dependency");
 const refs=[...expression.matchAll(/\$(1[0-2]|[1-9])(?!\d)/g)].map(m=>Number(m[1])-1);
 if(!refs.length||refs.some(i=>i>=index||!SOURCES.has(steps[i]?.name)))throw Error("invalid_dependency");
 // Require a complete arithmetic expression even before actual values exist.
 const sample=expression.replace(/\$(?:1[0-2]|[1-9])(?!\d)/g,"(1)");
 if(sample.includes("$"))throw Error("invalid_dependency");
 validateSyntax(sample);
 return {expression,refs:[...new Set(refs)]};
}
function decimal(value){
 const s=String(value);
 if(!/[eE]/.test(s))return s;
 const m=/^(-?)(\d)(?:\.(\d+))?e([+-]?\d+)$/i.exec(s);
 if(!m)throw Error("invalid_dependency_value");
 const digits=m[2]+(m[3]||""),point=1+Number(m[4]);
 if(point<=0)return m[1]+"0."+"0".repeat(-point)+digits;
 if(point>=digits.length)return m[1]+digits+"0".repeat(point-digits.length);
 return m[1]+digits.slice(0,point)+"."+digits.slice(point);
}
function resolveDependency(spec,receipts,steps){
 const expression=spec.expression.replace(/\$(1[0-2]|[1-9])(?!\d)/g,(_,n)=>{
  const i=Number(n)-1,receipt=receipts[i];
  const result=receipt?.status==="completed"&&receipt.name===steps[i]?.name?validateResult(receipt.name,receipt.result):null;
  if(!result||typeof result.value!=="number")throw Error("missing_dependency_result");
  return "("+decimal(result.value)+")";
 });
 calculate(expression);
 return {name:"calculate",arguments:{expression}};
}
function requestedDependency(text){
 const s=String(text||"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase();
 return /\b(?:resultado|valor|numero|total|face|soma|quantia)\b/.test(s)&&/\b(?:calcul\w*|multipli(?:c|qu)\w*|divid\w*|som[ae]\w*|subtrai\w*|adicione|dobr\w*|tripli\w*)\b/.test(s);
}
module.exports={dependencySpec,resolveDependency,requestedDependency,decimal};
