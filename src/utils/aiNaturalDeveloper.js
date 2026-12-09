"use strict";
const {allowedOwnerChat}=require("./aiOwnerChatAccess");
const {validateCases}=require("./aiCommandTest");
function parseNaturalDeveloper(text,botName=""){
    if(typeof text!=="string"||Buffer.byteLength(text)>4000||/[\u0000-\u001f\u007f]/.test(text))return null;
    let value=text.trim().replace(/^(?:ei|oi|opa|fala)[ ,!:\-]+/iu,"");
    const name=String(botName||"").trim();
    if(name&&value.toLowerCase().startsWith(name.toLowerCase())&&/^[ ,!:\-]/.test(value.slice(name.length)))value=value.slice(name.length).replace(/^[ ,!:\-]+/,"");
    value=value.replace(/^@\d{5,20}[ ,!:\-]+/,"").replace(/^por favor[, ]+/iu,"");
    const path=n=>"src/commands/member/"+n.toLowerCase()+".js";
    const create=/^(?:(?:quero que você|quero que vc|pode|consegue|preciso que você|preciso que vc)\s+)?(?:cria|crie|criar|gera|gere|gerar|faz|faça|fazer|desenvolva|desenvolver)\s+(?:um\s+)?(?:novo\s+)?comando\s+(?:chamado\s+)?([a-z][a-z0-9_-]{0,39})\s+(?:que\s+|para\s+|pra\s+|:\s*)(.+)$/iu.exec(value);
    if(create){
        const parts=create[2].split(/\s+casos:\s*/iu);
        const task=parts[0].trim();
        if(!task||Buffer.byteLength(task)>3000||parts.length>2)return {error:"Descreva o comando e, se quiser testes, até três casos no formato entrada -> resposta."};
        if(parts.length===1)return {command:"\\ ai build "+path(create[1])+"\n"+JSON.stringify({task,autoCases:true})};
        try{
            const cases=validateCases(parts[1].split(/\s*;\s*/).map(item=>{
                const p=item.split(/\s*->\s*/);
                if(p.length!==2)throw Error("invalid_cases");
                return {args:p[0].trim()?p[0].trim().split(/\s+/):[],expected:p[1].trim()};
            }));
            return {command:"\\ ai build "+path(create[1])+"\n"+JSON.stringify({task,cases})};
        }catch{return {error:"Casos inválidos. Use até três pares, por exemplo: casos: 2 -> 4; 5 -> 10"};}
    }
    // Resolve references only inside the authorized console session, never from chat history or the model.
    const follow=value.replace(/^agora\s+/iu,"").replace(/^(?:pode|consegue)\s+/iu,"");
    const code=/^(?:manda|mande|enviar|envia|envie|mostra|mostre|mostrar|me envia|me envie|me manda|me mande)\s+(?:o\s+)?c[oó]digo(?:\s+(?:completo|atualizado))?(?:\s+(?:do comando(?:\s+(?:criado|atualizado|anterior))?|do rascunho|dele))?[.!?]?$/iu;
    if(code.test(follow))return {command:"\\ ai last-code"};
    if(/^(?:testa|teste|testar|executa|execute|executar)(?:\s+(?:ele|esse comando|o comando))?\s+(?:novamente|de novo|outra vez)[.!?]?$/iu.test(follow))return {command:"\\ ai last-rerun"};
    const trial=/^(?:testa|teste|testar|executa|execute|executar)\s+(?:ele|esse comando|este comando|o comando|o rascunho)(?:\s+(?:usando|com|usando o|com o))\s+(?:(?:o\s+)?(?:n[uú]mero|valor)\s+)?(.+)$/iu.exec(follow);
    if(trial){
        const args=trial[1].replace(/[!?]$/u,"").trim().split(/\s+/u);
        if(args.length>8||args.some(a=>Buffer.byteLength(a)>100))return {error:"Informe até oito argumentos curtos."};
        return {command:"\\ ai last-run\n"+JSON.stringify(args)};
    }
    if(/^(?:analisa|analise|diagnostica|diagnostique)\s+(?:ele|esse comando|este comando|o comando criado|o rascunho)[.!?]?$/iu.test(follow))return {command:"\\ ai last-diagnose"};
    if(/^(?:corrige|corrija)\s+(?:ele|esse comando|este comando|o código|o rascunho)[.!?]?$/iu.test(follow))return {command:"\\ ai last-fix"};
    const edit=/^(?:adiciona|adicione|altera|altere|muda|mude|modifica|modifique|corrige|corrija)\s+(.+)$/iu.exec(follow);
    // Limit implicit editing to an explicit reference to a code feature, not general bot instructions.
    if(edit&&/^(?:uma mensagem de erro|uma validação|a mensagem de erro|o código (?:dele|do comando|do rascunho)|a resposta (?:dele|do comando|do rascunho))\b/iu.test(edit[1])){
        if(Buffer.byteLength(follow)>3000)return {error:"Descreva uma alteração mais curta."};
        return {command:"\\ ai last-edit\n"+follow};
    }
    const draft=/^(?:analisa|analise|diagnostica|diagnostique|corrige|corrija)\s+(?:o\s+)?rascunho\s+([a-z][a-z0-9_-]{0,39})[.!?]?$/iu.exec(value);
    if(draft)return {command:"\\ ai "+(/^corrig/iu.test(value)?"fix":"diagnose")+" "+path(draft[1])};
    const test=/^(?:testa|teste)\s+(?:o\s+)?rascunho\s+([a-z][a-z0-9_-]{0,39})\s+com\s+casos:\s*(.+)$/iu.exec(value);
    if(test){
        try{
            const cases=validateCases(test[2].split(/\s*;\s*/).map(item=>{
                const p=item.split(/\s*->\s*/);if(p.length!==2)throw Error("invalid_cases");
                return {args:p[0].trim()?p[0].trim().split(/\s+/):[],expected:p[1].trim()};
            }));
            return {command:"\\ ai test "+path(test[1])+"\n"+JSON.stringify(cases)};
        }catch{return {error:"Casos inválidos. Use até três pares entrada -> resposta."};}
    }
    return null;
}
function createNaturalDeveloper({enabled=()=>false,groupEnabled=()=>false,botName=()=>"",dispatch}={}){
    return async ctx=>{
        if(!enabled()||ctx?.isOwner!==true||ctx.naturalOwnerVerified!==true||!allowedOwnerChat(ctx)||ctx.isCommand||ctx.isInternal)return false;
        if(ctx.isGroup===true&&(!groupEnabled()||ctx.sender!==ctx.message.key.participant))return false;
        if(ctx.isGroup===false&&ctx.sender!==ctx.chat)return false;
        const result=parseNaturalDeveloper(ctx.text,botName());
        if(!result)return false;
        const say=text=>ctx.sock.sendMessage(ctx.chat,{text},{quoted:ctx.message});
        if(result.error){await say(result.error);return true;}
        if(!await dispatch({...ctx,text:result.command}))await say("Agente indisponível. Ative o terminal com "+ctx.prefix+"console shell on.");
        return true;
    };
}
module.exports={parseNaturalDeveloper,createNaturalDeveloper};
