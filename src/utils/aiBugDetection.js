"use strict";
const {parseScript}=require("meriyah");
const {checkSource}=require("./aiExecutionEngine");
const {analyzeDraft}=require("./aiArchitectureReview");
const {projectContext}=require("./aiProjectContext");
const MAX=65536,MAX_NODES=20000;
function identifier(n,name){return n?.type==="Identifier"&&n.name===name;}
function property(n){
    if(!n)return null;
    if(!n.computed&&n.property?.type==="Identifier")return n.property.name;
    return n.property?.type==="Literal"&&typeof n.property.value==="string"?n.property.value:null;
}
function exportTarget(n){return n?.type==="MemberExpression"&&identifier(n.object,"module")&&property(n)==="exports";}
function keyOf(p){return !p.computed&&p.key?.type==="Identifier"?p.key.name:p.key?.type==="Literal"&&typeof p.key.value==="string"?p.key.value:null;}
function astReview(source){
    if(typeof source!=="string"||Buffer.byteLength(source)>MAX)throw Error("invalid_source");
    const findings=[];let ast;
    function add(code,node,severity="review"){
        if(findings.length<30)findings.push({code,severity,line:node?.loc?.start?.line||null});
    }
    try{ast=parseScript(source,{loc:true});}
    catch{return {status:"parser_unavailable_or_rejected",findings:[{code:"ast_parse_unconfirmed",severity:"review",line:null}],complete:false};}
    const exports=ast.body.filter(n=>n.type==="ExpressionStatement"&&n.expression?.type==="AssignmentExpression"&&n.expression.operator==="="&&exportTarget(n.expression.left));
    if(exports.length!==1)add("export_shape_unverified",exports[0]||ast);
    const object=exports.length===1?exports[0].expression.right:null;
    if(object?.type==="ObjectExpression"){
        const fields=new Map();
        for(const p of object.properties){
            const k=keyOf(p);
            if(p.type!=="Property"||!k){add("dynamic_export_property",p);continue;}
            if(fields.has(k))add("duplicate_export_property",p);
            fields.set(k,p);
        }
        const name=fields.get("name")?.value;
        if(!name)add("command_name_unverified",object);
        else{
            const aliases=name.type==="ArrayExpression"?name.elements:[name];
            if(!aliases.length||aliases.some(a=>a?.type!=="Literal"||typeof a.value!=="string"||!a.value.trim()))add("command_alias_unverified",name);
            else if(new Set(aliases.map(a=>a.value.trim().toLowerCase())).size!==aliases.length)add("duplicate_command_alias",name);
        }
        const execute=fields.get("execute")?.value;
        if(!execute||!["FunctionExpression","ArrowFunctionExpression"].includes(execute.type))add("execute_function_unverified",fields.get("execute")||object);
        if(fields.has("category"))add("explicit_category_review",fields.get("category"));
    }else if(object)add("export_not_literal_object",object);
    const methods=projectContext().commandContract.context;
    const stack=[{node:ast,parent:null}];let count=0;
    while(stack.length){
        const {node:n,parent}=stack.pop();
        if(++count>MAX_NODES){add("analysis_node_limit",n);break;}
        if(n.type==="CallExpression"&&n.callee?.type==="MemberExpression"&&identifier(n.callee.object,"ctx")){
            const method=property(n.callee);
            if(!method||!Object.hasOwn(methods,method))add("ctx_call_unreviewed",n);
            if(["reply","replyNYX","react"].includes(method)&&parent?.type==="ExpressionStatement")add("reply_not_awaited",n);
        }
        if(n.type==="AssignmentExpression"&&n.left?.type==="MemberExpression"&&identifier(n.left.object,"ctx")&&["isOwner","isAdmin","isGroup","sender","chat","sessionId"].includes(property(n.left)))add("trusted_context_assignment",n);
        if(n.type==="CallExpression"&&identifier(n.callee,"require")&&(n.arguments.length!==1||n.arguments[0]?.type!=="Literal"||typeof n.arguments[0].value!=="string"))add("dynamic_require_review",n);
        for(const [k,v] of Object.entries(n)){
            if(k==="loc")continue;
            if(Array.isArray(v)){for(let i=v.length-1;i>=0;i--)if(v[i]&&typeof v[i].type==="string")stack.push({node:v[i],parent:n});}
            else if(v&&typeof v.type==="string")stack.push({node:v,parent:n});
        }
    }
    return {status:findings.length?"review_required":"no_obvious_findings",findings,complete:false};
}
async function diagnoseDraft(name,source,{check=checkSource}={}){
    const architecture=analyzeDraft(name,source);
    const syntax=await check(source);
    if(syntax?.status!=="passed"||syntax.exitCode!==0){
        const failed=syntax?.status==="failed";
        const line=typeof syntax?.output==="string"?Number(/source\.cjs:(\d+)/.exec(syntax.output)?.[1]||0):0;
        return {status:failed?"syntax_error":"check_unavailable",syntax:failed?"failed":"unavailable",findings:[{code:failed?"node_syntax_error":"syntax_check_unavailable",severity:failed?"confirmed":"review",line:line||null}],architecture,executed:false,complete:false};
    }
    const ast=astReview(source);
    return {...ast,syntax:"passed",architecture,executed:false};
}
function formatDiagnosis(r){
    return ["Bug Detection — diagnóstico estático","Sintaxe: "+r.syntax,...r.findings.map(f=>f.severity+" | "+f.code+(f.line?" | linha "+f.line:"")),...(r.findings.length?[]:["Nenhum alerta AST nos padrões analisados."]),"Código não executado. Alertas não comprovam bugs de execução."].join("\n");
}
module.exports={astReview,diagnoseDraft,formatDiagnosis};
