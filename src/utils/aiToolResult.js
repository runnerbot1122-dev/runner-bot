"use strict";
// Reviewed scalar results only. No message text, arguments, recipient, raw command output,
// arbitrary strings, provider response or private server data crosses this boundary.
const COMMAND_TO_TOOL=Object.freeze({calc:"calculate",dado:"roll_dice",caraoucoroa:"flip_coin",sorte:"choose_option",ping:"bot_ping",clima:"query_weather",devhost:"query_hosting"});
function validateResult(tool,result){
 if(!result||Object.getPrototypeOf(result)!==Object.prototype||Object.keys(result).length!==2||!Object.hasOwn(result,"kind")||!Object.hasOwn(result,"value"))return null;
 const {kind,value}=result;
 if(tool==="calculate"&&kind==="number"&&typeof value==="number"&&Number.isFinite(value)&&Math.abs(value)<=1e100)return {kind,value};
 if(tool==="roll_dice"&&kind==="die"&&Number.isInteger(value)&&value>=1&&value<=6)return {kind,value};
 if(tool==="flip_coin"&&kind==="coin"&&["cara","coroa"].includes(value))return {kind,value};
 if(tool==="choose_option"&&kind==="option_index"&&Number.isInteger(value)&&value>=1&&value<=10)return {kind,value};
 if(tool==="bot_ping"&&kind==="latency_ms"&&Number.isFinite(value)&&value>=0&&value<=60000)return {kind,value};
 if(tool==="query_weather"&&kind==="temperature_c"&&Number.isFinite(value)&&value>=-100&&value<=100)return {kind,value};
 if(tool==="query_hosting"&&kind==="rss_mib"&&Number.isFinite(value)&&value>=0&&value<=1e9)return {kind,value};
 if(tool==="query_hosting"&&kind==="uptime_s"&&Number.isSafeInteger(value)&&value>=0)return {kind,value};
 return null;
}
function commandResult(command,result,args){
 const tool=Object.hasOwn(COMMAND_TO_TOOL,command)?COMMAND_TO_TOOL[command]:null;
 if(!tool||result?.ok!==true)return null;
 const value=validateResult(tool,result.agentResult);
 if(!value)return null;
 if(tool==="choose_option"&&(!Array.isArray(args)||value.value>args.length))return null;
 return value;
}
function resultLabel(result){
 if(!result)return "";
 switch(result.kind){
  case "latency_ms":return "resposta local: "+result.value+" ms";
  case "temperature_c":return "temperatura: "+result.value+" °C";
  case "rss_mib":return "RSS: "+result.value+" MiB";
  case "uptime_s":return "uptime: "+result.value+" s";
  case "number":return "resultado: "+String(result.value);
  case "die":return "dado: "+result.value;
  case "coin":return "moeda: "+result.value;
  case "option_index":return "opção nº "+result.value;
  default:return "";
 }
}
module.exports={validateResult,commandResult,resultLabel};
