"use strict";
const {table,sendTable}=require("../../utils/aiRichMessages");
const {allowed}=require("../../utils/aiDeveloperInspector");
const VALID=/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
function createLookup(request=fetch){
    let busy=false;
    return async function lookup(name){
        if(typeof name!=="string"||name.length>100||!VALID.test(name))throw Error("invalid_package");
        if(busy)throw Error("busy");busy=true;
        try{
            const response=await request("https://registry.npmjs.org/"+encodeURIComponent(name)+"/latest",{method:"GET",redirect:"error",signal:AbortSignal.timeout(10000),headers:{Accept:"application/json"}});
            if(!response.ok||!response.body)throw Error("unavailable");
            const reader=response.body.getReader(),chunks=[];let size=0;
            try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>256*1024)throw Error("too_large");chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}
            const d=JSON.parse(Buffer.concat(chunks).toString("utf8"));
            if(d.name!==name||typeof d.version!=="string")throw Error("invalid_response");
            const field=v=>typeof v==="string"&&v.trim()?v.trim().slice(0,250):"Não informado";
            return table("NPM — "+name,["Campo","Valor"],[
                ["Pacote",name],["Versão (latest)",field(d.version)],["Licença",field(d.license)],
                ["Node.js",field(d.engines?.node)],["Gerenciador",field(d.packageManager)],
                ["Dependências",Object.keys(d.dependencies||{}).length]
            ],typeof d.description==="string"?d.description.trim().slice(0,450):"");
        }finally{busy=false;}
    };
}
const lookup=createLookup();
module.exports={name:"npminfo",description:"Consulta metadados públicos de pacote npm (não instala)",async execute(ctx){
    if(!allowed(ctx)){await ctx.reply("Disponível somente no privado do dono.");return {ok:false};}
    if(ctx.args?.length!==1){await ctx.reply("Use "+ctx.prefix+"npminfo <pacote>.");return {ok:false};}
    let result;
    try{result=await lookup(ctx.args[0]);}catch{await ctx.reply("Não consegui consultar esse pacote.");return {ok:false};}
    await sendTable(ctx,result);return {ok:true};
},createLookup};
