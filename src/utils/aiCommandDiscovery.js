"use strict";
// Introspection is based on the live reviewed registry, not a model guess.
// Alias dispatch is strictly limited to a registered reviewed implementation.
const {directOwner}=require("./aiPortableAgent");
function request(text,botName=""){
 if(typeof text!=="string"||text.length>800||/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(text))return null;
 let s=text.trim().replace(/^(?:ei|oi|opa|fala)[ ,!:\-]+/iu,"");
 if(botName&&s.toLowerCase().startsWith(botName.toLowerCase())&&/^[ ,!:\-]/.test(s.slice(botName.length)))s=s.slice(botName.length).replace(/^[ ,!:\-]+/,"");
 s=s.replace(/^por favor[, ]+/iu,"").trim();
 if(/^(?:(?:quais (?:s[aã]o )?(?:as )?ferramentas (?:que )?(?:voc[eê]|vc) (?:pode|consegue) (?:usar|utilizar)|o que (?:voc[eê]|vc) consegue fazer|quais (?:s[aã]o )?(?:as )?suas capacidades)|quais (?:s[aã]o )?(?:os )?comandos (?:que (?:voc[eê]|vc) (?:pode|consegue) executar|dispon[ií]veis (?:no|para o) agent)|(?:liste|mostre|lista|mostra) (?:as )?ferramentas (?:do agent|dispon[ií]veis)|cat[aá]logo (?:do agent|de ferramentas))[?!.]*$/iu.test(s))return {kind:"catalog"};
 // Exact informational questions, not instructions to run the command.
 const inspect=/^(?:(?:(?:pode(?:ria)?|consegue) (?:me )?)?(?:explique|explicar|me explica|me explique) (?:o )?comando|ajuda (?:do|sobre o) comando|como (?:usar|uso|funciona) (?:o )?comando|(?:para|pra) que serve (?:o )?comando|qual (?:é |e )?a fun[cç][aã]o do comando|o que faz (?:o )?comando)\s+([a-z][a-z0-9_-]{0,39})[?!.]*$/iu.exec(s)
  || /^(?:o que (?:o )?comando)\s+([a-z][a-z0-9_-]{0,39})\s+faz[?!.]*$/iu.exec(s);
 if(inspect)return {kind:"inspect",alias:inspect[1].toLowerCase()};
 const execute=/^(?:execute|executa|executar|rode|rodar|use|usar|chame)\s+o?\s*comando\s+([a-z][a-z0-9_-]{0,39})(?:\s+(.+))?$/iu.exec(s);
 if(execute)return {kind:"execute",alias:execute[1].toLowerCase(),args:execute[2]||""};
 return null;
}
function argumentsFor(tool,raw){
 const text=raw.trim();
 if(!tool.parameters.required.length)return text?null:{};
 switch(tool.name){
  case "calculate":return {expression:text};
  case "query_weather":return {city:text};
  case "lookup_ddd":return {code:text};
  case "lookup_encyclopedia":case "search_movies":case "movie_details":return {topic:text};
  case "make_text_sticker":return {text};
  case "calculate_age":return {date:text};
  case "translate_text":case "speak_text":{
   const match=/^(pt|en|es|fr|de|it|ja|ko|ru|ar|zh-CN)\s+(.+)$/u.exec(text);
   return match?{language:match[1],text:match[2]}:null;
  }
  case "multiplication_table":return {number:text};
  case "make_nickname":case "generate_qr":return {text};
  case "style_text":{
   const m=/^(smallcaps|fullwidth|bolinha)\s+(.+)$/iu.exec(text);
   return m?{style:m[1].toLowerCase(),text:m[2]}:null;
  }
  case "create_poll":{const [question,...options]=text.split("|").map(v=>v.trim());return {question,options};}
  case "choose_option":return {options:text.split("|").map(v=>v.trim())};
  case "color_palette":return {colors:text.split(/\s+/)};
  case "bar_chart":return {rows:text.split("|").map(v=>v.trim())};
  case "query_hosting":case "query_github":return {view:text.toLowerCase()};
  case "inspect_code":case "check_code_syntax":return {target:text.toLowerCase()};
  default:return null;
 }
}
function usage(tool){
 const names={create_poll:"pergunta | opção A | opção B",lookup_ddd:"DDD",lookup_encyclopedia:"termo",search_movies:"título",movie_details:"título ou ID IMDb",make_text_sticker:"texto",calculate_age:"DD/MM/AAAA",query_weather:"cidade",translate_text:"idioma texto",speak_text:"idioma texto",calculate:"expressão",multiplication_table:"número",make_nickname:"apelido",generate_qr:"texto",style_text:"estilo texto",choose_option:"opção A | opção B",color_palette:"#HEX #HEX",bar_chart:"A=1 | B=2",query_hosting:"status|resources|version",query_github:"repo|branches|commits|ci",inspect_code:"alvo",check_code_syntax:"alvo"};
 return "execute o comando "+tool.command+(names[tool.name]?" "+names[tool.name]:"");
}
function resolve(ctx,registry,botName){
 if(!directOwner(ctx))return null;
 const req=request(ctx.text,botName);
 if(!req)return null;
 const reply=text=>({text,provider:"local",diagnostic:true});
 const catalog=registry.catalog(ctx);
 if(req.kind==="catalog")return {reply:reply(catalog.length?"Ferramentas disponíveis neste chat ("+catalog.length+"):\n"+catalog.map(t=>"- "+t.command+": "+t.description).join("\n"):"Nenhuma ferramenta revisada disponível neste chat.")};
 const matches=catalog.filter(t=>t.aliases.includes(req.alias));
 if(matches.length!==1)return {reply:reply("Esse comando não está disponível para execução pelo Agent neste chat.")};
 const tool=matches[0];
 if(req.kind==="inspect")return {reply:reply(tool.command+"\n"+tool.description+"\nAliases: "+tool.aliases.join(", ")+"\nUso: "+usage(tool))};
 const args=argumentsFor(tool,req.args);
 const call={name:tool.name,arguments:args};
 try{if(!args)throw Error("invalid");registry.validateRequest(ctx,call);}
 catch{return {reply:reply("Argumentos inválidos. Uso: "+usage(tool))};}
 return {call};
}
module.exports={request,resolve,argumentsFor};
