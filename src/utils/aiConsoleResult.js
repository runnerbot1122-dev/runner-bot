"use strict";
const STATUSES=Object.freeze({
    passed:"Execução concluída",
    failed:"Erro na execução do código",
    timeout:"Limite de tempo excedido",
    output_limit:"Limite de saída excedido",
    runner_error:"Falha na infraestrutura"
});
const ERRORS=Object.freeze({
    runner_disabled:"Executor indisponível",
    busy:"Executor ocupado",
    invalid_draft:"Rascunho inválido",
    draft_conflict:"Integridade do rascunho não confirmada",
    image_unavailable:"Imagem de execução indisponível",
    runner_unavailable:"Executor indisponível",
    cleanup_unconfirmed:"Limpeza do ambiente não confirmada"
});
function sanitize(value){
    // Escape invisible controls and formatting controls rather than interpreting them.
    const raw=typeof value==="string"?value:"";
    const limited=raw.slice(0,12000);
    const text=limited.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g,c=>"\\u"+c.charCodeAt(0).toString(16).padStart(4,"0"));
    return {text:text.slice(0,3000),truncated:raw.length>limited.length||text.length>3000};
}
function normalizeResult(result){
    if(!result||typeof result.status!=="string"||!Object.hasOwn(STATUSES,result.status))throw Error("invalid_result");
    const code=result.exitCode;
    if(code!==null&&(!Number.isInteger(code)||code<0||code>255))throw Error("invalid_result");
    if((result.status==="passed"&&code!==0)||(result.status==="failed"&&code!==1))throw Error("invalid_result");
    if(typeof result.output!=="string")throw Error("invalid_result");
    const output=sanitize(result.output);
    return Object.freeze({status:result.status,label:STATUSES[result.status],exitCode:code,output:output.text,truncated:output.truncated||result.truncated===true,outputTrusted:false});
}
function normalizeFailure(error){
    const key=typeof error?.message==="string"&&Object.hasOwn(ERRORS,error.message)?error.message:"runner_unavailable";
    return Object.freeze({status:"runner_error",label:ERRORS[key],exitCode:null,output:"",truncated:false,outputTrusted:false});
}
function formatResult(result,language="javascript"){
    if(!["javascript","python"].includes(language))throw Error("invalid_language");
    const r=normalizeResult(result);
    return ["Developer Console — "+(language==="python"?"Python":"JavaScript"),r.label,"Código de saída: "+(r.exitCode??"indisponível"),"Saída do processo (não verificada):",r.output||"(sem saída)",...(r.truncated?["[Saída truncada]"]:[])].join("\n");
}
module.exports={normalizeResult,normalizeFailure,formatResult};
