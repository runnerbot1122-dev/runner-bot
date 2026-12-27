"use strict";
// Independent Runner media-intent expansion, inspired by CODY's addressed-media routing.
// Attachment alone is not consent. Existing owner, mode, quote and size checks remain.
function mediaQuestion(text){
 if(typeof text!=="string"||!text.trim()||text.length>1200||/[\u0000-\u001f\u007f]/.test(text))return false;
 const s=text.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().trim().replace(/\s+/g," ");
 return /(?:^|\s)(?:(?:o que|oq|o q|que) (?:vc |voce )?(?:acha|achou|entende|entendeu|significa|quer dizer|ta errado|esta errado|deu errado|e isso)|(?:qual|quais) (?:e |sao )?(?:o problema|os problemas|o erro|os erros|a diferenca|as diferencas|a causa)|(?:como|pq|por que) (?:eu )?(?:resolvo|resolver|corrijo|corrigir|conserto|consertar|funciona|aconteceu|deu isso)|(?:ta|esta|isso ta|isso esta) (?:certo|correto|errado)|(?:me )?(?:ajuda|ajude) (?:com isso|a entender)|(?:tem|ha) (?:algum|alguma) (?:erro|problema|falha)|(?:compara|compare) (?:isso|essa|esse|com|a imagem|o video|o audio|o pdf))(?:[\s?!.]|$)/u.test(s);
}
function explicitMediaPrompt(text,legacy){
 return typeof text==="string"&&text.length<=1200&&text.trim().length>0&&(legacy.test(text)||mediaQuestion(text));
}
module.exports={mediaQuestion,explicitMediaPrompt};
