"use strict";
// Shared presentation data for authenticated receipt snapshots; no transport.
const {validateTable}=require("./aiRichTable");
const STATUS=Object.freeze({
 checked:Object.freeze({label:"Consulta confirmada",detail:"A consulta retornou dados verificáveis. Isso não significa que o componente está saudável."}),
 finding:Object.freeze({label:"Falha de sintaxe observada",detail:"A verificação encontrou uma falha de sintaxe. Nenhuma correção foi aplicada."}),
 unconfirmed:Object.freeze({label:"Sem confirmação",detail:"Não foi possível confirmar o resultado desta consulta. Isso não comprova uma falha do componente."}),
 pending:Object.freeze({label:"Não concluída",detail:"A consulta ainda não tem resultado confirmado neste registro."})
});
function buildMissionTable(snapshot){
 if(!snapshot||typeof snapshot.active!=="boolean"||!Array.isArray(snapshot.steps)||!snapshot.steps.length||snapshot.steps.length>4||!snapshot.steps.every(s=>s&&typeof s.label==="string"&&Object.hasOwn(STATUS,s.status)))return null;
 return validateTable({title:snapshot.active?"Diagnóstico em andamento":"Último diagnóstico",headers:["Consulta","Resultado"],rows:snapshot.steps.map(s=>[s.label,STATUS[s.status].label])});
}
module.exports={buildMissionTable,STATUS};
