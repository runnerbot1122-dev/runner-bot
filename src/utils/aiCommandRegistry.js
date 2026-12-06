"use strict";
const assert=require("node:assert/strict");
const TOOLS=Object.freeze([
    Object.freeze({name:"show_menu",command:"menu",category:"menu",description:"Envia o menu principal original do bot quando o dono pedir para abrir ou mostrar o menu.",schema:{type:"object",properties:{},required:[],additionalProperties:false}}),
    Object.freeze({name:"roll_dice",command:"dado",description:"Lança um dado virtual de seis faces para uma brincadeira.",schema:{type:"object",properties:{},required:[],additionalProperties:false}}),
    Object.freeze({name:"choose_option",command:"sorte",description:"Escolhe aleatoriamente uma opção de uma lista informada pelo usuário, sem dinheiro ou apostas.",schema:{type:"object",properties:{options:{type:"array",items:{type:"string",minLength:1,maxLength:80},minItems:2,maxItems:10}},required:["options"],additionalProperties:false}}),
    Object.freeze({name:"bot_ping",command:"ping",description:"Executa o comando de teste de resposta do bot; não é um teste de saúde da infraestrutura.",schema:{type:"object",properties:{},required:[],additionalProperties:false}})
]);
function fail(code){return Object.assign(Error(code),{code});}
function plain(value){return value!==null&&typeof value==="object"&&[Object.prototype,null].includes(Object.getPrototypeOf(value));}
function validate(tool,args){
    if(!plain(args))throw fail("invalid_arguments");
    if(tool.name==="choose_option"){
        if(Object.keys(args).length!==1||!Object.hasOwn(args,"options")||!Array.isArray(args.options)||args.options.length<2||args.options.length>10||
            args.options.some(s=>typeof s!=="string"||!s.trim()||s.length>80||/[\u0000-\u001f\u007f]/.test(s)))throw fail("invalid_arguments");
        return args.options.map(s=>s.trim());
    }
    if(Object.keys(args).length)throw fail("invalid_arguments");
    return [];
}
function createRegistry({loader,runCommand}){
    assert.equal(typeof loader?.get,"function");
    assert.equal(typeof runCommand,"function");
    function available(tool){
        const command=loader.get(tool.command);
        return command?.category===(tool.category||"member")&&typeof command.execute==="function";
    }
    return {
        list(ctx){
            if(ctx?.isOwner!==true)return [];
            return TOOLS.filter(available).map(({name,description,schema})=>({name,description,parameters:structuredClone(schema)}));
        },
        async execute(ctx,request){
            // Context must originate from the trusted message handler, never from model arguments.
            if(ctx?.isOwner!==true)throw fail("forbidden");
            if(typeof ctx.chat!=="string"||typeof ctx.sender!=="string"||!ctx.message?.key?.id||
               ctx.message.key.fromMe!==false||typeof ctx.prefix!=="string"||!ctx.prefix||
               !ctx.sock||ctx.isGroup!==ctx.chat.endsWith("@g.us"))throw fail("invalid_context");
            if(!plain(request)||Object.keys(request).length!==2||!Object.hasOwn(request,"name")||!Object.hasOwn(request,"arguments"))throw fail("invalid_request");
            const tool=TOOLS.find(t=>t.name===request.name);
            if(!tool||!available(tool))throw fail("unknown_tool");
            const args=validate(tool,request.arguments);
            // Never merge model-supplied identity, destination or permissions into this context.
            const commandCtx={...ctx,command:tool.command,args,aiToolCall:true,text:ctx.prefix+tool.command+(args.length?" "+args.join(" "):""),customReactionSent:false,customReactionEmoji:null};
            const result=await runCommand(commandCtx);
            return {tool:tool.name,status:result?.status==="completed"?"completed":"unconfirmed"};
        }
    };
}
let singleton;
function getRegistry(){
    if(!singleton)singleton=createRegistry({loader:require("../core/loader"),runCommand:require("../core/commandRunner")});
    return singleton;
}
module.exports={createRegistry,getRegistry};
