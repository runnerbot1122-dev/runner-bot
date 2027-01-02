"use strict";
// Reviewed scalar results only. No message text, arguments, recipient, raw command output,
// arbitrary strings, provider response or private server data crosses this boundary.
const COMMAND_TO_TOOL=Object.freeze({calc:"calculate",dado:"roll_dice",caraoucoroa:"flip_coin",sorte:"choose_option",ping:"bot_ping",clima:"query_weather",devhost:"query_hosting",imdb:"search_movies",imdbinfo:"movie_details",noticias:"latest_news",ddd:"lookup_ddd",infogrupo:"current_group_info",statusia:"ai_mode_status"});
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
 if(tool==="query_hosting"&&kind==="node_version"&&typeof value==="string"&&/^v\d{1,3}\.\d{1,4}\.\d{1,4}$/.test(value))return {kind,value};
 if(tool==="lookup_ddd"&&kind==="state_code"&&["AC","AL","AP","AM","BA","CE","DF","ES","GO","MA","MT","MS","MG","PA","PB","PR","PE","PI","RJ","RN","RS","RO","RR","SC","SP","SE","TO"].includes(value))return {kind,value};
 if(tool==="movie_details"&&kind==="movie_rating"&&typeof value==="number"&&Number.isFinite(value)&&value>=0&&value<=10)return {kind,value};
 if(tool==="search_movies"&&kind==="movie_count"&&Number.isInteger(value)&&value>=1&&value<=8)return {kind,value};
 if(tool==="current_group_info"&&kind==="member_count"&&Number.isSafeInteger(value)&&value>=0&&value<=100000)return {kind,value};
 if(tool==="ai_mode_status"&&kind==="ai_mode"&&["active","inactive"].includes(value))return {kind,value};
 if(tool==="latest_news"&&kind==="headline_count"&&Number.isInteger(value)&&value>=1&&value<=5)return {kind,value};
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
  case "node_version":return "Node.js: "+result.value;
  case "state_code":return "estado: "+result.value;
  case "movie_rating":return "nota IMDb: "+result.value+"/10";
  case "movie_count":return "títulos encontrados: "+result.value;
  case "member_count":return "membros: "+result.value;
  case "ai_mode":return "modo IA: "+(result.value==="active"?"ativo":"desativado");
  case "headline_count":return "manchetes: "+result.value;
  case "number":return "resultado: "+String(result.value);
  case "die":return "dado: "+result.value;
  case "coin":return "moeda: "+result.value;
  case "option_index":return "opção nº "+result.value;
  default:return "";
 }
}
// Failure classifications are intentionally closed: no raw errors, upstream
// response text, tokens, local paths or provider-controlled instructions.
const FAILURE_LABELS=Object.freeze({
 timeout:"tempo limite excedido",rate_limit:"limite de solicitações atingido",
 not_found:"recurso não encontrado",upstream_unavailable:"serviço externo indisponível",
 invalid_input:"entrada inválida",invalid_response:"resposta inválida do serviço",
 forbidden:"operação não autorizada",missing_dependency:"resultado anterior indisponível",
 validation_failed:"validação da etapa falhou"
});
function validateFailure(value){return typeof value==="string"&&Object.hasOwn(FAILURE_LABELS,value)?value:null;}
function failureLabel(value){return validateFailure(value)?FAILURE_LABELS[value]:"";}
function classifyExternalFailure(error){
 const status=error?.response?.status;
 if(error?.code==="ECONNABORTED"||error?.code==="ETIMEDOUT"||error?.name==="TimeoutError"||status===408||status===504)return "timeout";
 if(status===429)return "rate_limit";
 if(status===404)return "not_found";
 if(status===400)return "invalid_input";
 if(status===401||status===403)return "forbidden";
 if(Number.isInteger(status)&&status>=500&&status<=599)return "upstream_unavailable";
 if(["ENOTFOUND","EAI_AGAIN","ECONNREFUSED","ECONNRESET"].includes(error?.code))return "upstream_unavailable";
 return validateFailure(error?.code)||"invalid_response";
}
// Additional public observations for current-task reasoning only. No raw
// response, synopsis, content, credentials, arbitrary strings or server paths.
function validateEvidence(tool,value){
 if(!value||Object.getPrototypeOf(value)!==Object.prototype)return null;
 const exact=keys=>Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
 const number=(v,min,max)=>typeof v==="number"&&Number.isFinite(v)&&v>=min&&v<=max;
 if(tool==="query_weather"&&exact(["temperatureC","feelsLikeC","humidityPct","windKmh","minC","maxC"])&&
    ["temperatureC","feelsLikeC","minC","maxC"].every(k=>number(value[k],-100,100))&&number(value.humidityPct,0,100)&&number(value.windKmh,0,500)&&value.minC<=value.maxC)return {...value};
 if(tool==="movie_details"&&exact(["imdbId","rating","runtimeMinutes","year"])&&
    typeof value.imdbId==="string"&&/^tt\d{5,12}$/.test(value.imdbId)&&
    (value.rating===null||number(value.rating,0,10))&&
    (value.runtimeMinutes===null||Number.isInteger(value.runtimeMinutes)&&number(value.runtimeMinutes,1,3000))&&
    (value.year===null||Number.isInteger(value.year)&&number(value.year,1800,2200)))return {...value};
 return null;
}
function commandEvidence(command,result){
 const tool=Object.hasOwn(COMMAND_TO_TOOL,command)?COMMAND_TO_TOOL[command]:null;
 return tool&&result?.ok===true?validateEvidence(tool,result.agentEvidence):null;
}
module.exports={validateResult,commandResult,resultLabel,validateFailure,failureLabel,classifyExternalFailure,validateEvidence,commandEvidence};
