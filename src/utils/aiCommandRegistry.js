"use strict";
const assert=require("node:assert/strict");
const {TARGETS,allowed:developerAllowed}=require("./aiDeveloperInspector");
const {VIEWS}=require("./aiGitHubClient");
const {VIEWS:HOST_VIEWS}=require("./aiHostingStatus");
const TOOLS=Object.freeze([
    Object.freeze({name:"check_update",command:"devupdate",category:"owner",developer:true,description:"Consulta versão instalada, candidato main e CI observado. Somente leitura; não atualiza nem reinicia.",schema:{type:"object",properties:{},required:[],additionalProperties:false}}),
    Object.freeze({name:"query_hosting",command:"devhost",category:"owner",developer:true,description:"Consulta diagnóstico local da hospedagem: status, resources (CPU acumulada e memória do processo), version. Somente leitura no privado do dono.",schema:{type:"object",properties:{view:{type:"string",enum:Object.keys(HOST_VIEWS)}},required:["view"],additionalProperties:false}}),
    Object.freeze({name:"query_github",command:"devgithub",category:"owner",developer:true,description:"Consulta metadados do repositório GitHub do bot: repo, branches, commits ou ci. Somente leitura, no privado do dono.",schema:{type:"object",properties:{view:{type:"string",enum:Object.keys(VIEWS)}},required:["view"],additionalProperties:false}}),
    Object.freeze({name:"check_code_syntax",command:"devcheck",category:"owner",developer:true,description:"Executa exclusivamente node --check em cópia temporária de um arquivo revisado, quando o dono pedir verificação de sintaxe. Não executa o código nem testes funcionais.",schema:{type:"object",properties:{target:{type:"string",enum:Object.keys(TARGETS)}},required:["target"],additionalProperties:false}}),
    Object.freeze({name:"inspect_code",command:"devinspect",category:"owner",developer:true,description:"Inspeciona código local de um comando revisado, apenas quando o dono solicitar explicitamente leitura ou diagnóstico no privado. Não altera código.",schema:{type:"object",properties:{target:{type:"string",enum:Object.keys(TARGETS)}},required:["target"],additionalProperties:false}}),
    Object.freeze({name:"show_ai_menu",command:"menuia",category:"menu",description:"Envia o menu original das funções de inteligência artificial.",schema:{type:"object",properties:{},required:[],additionalProperties:false}}),
    Object.freeze({name:"show_bot_info",command:"botinfo",category:"owner",privateOnly:true,description:"Mostra as informações originais do bot no privado do dono.",schema:{type:"object",properties:{},required:[],additionalProperties:false}}),
    Object.freeze({name:"make_sticker",command:"fig",media:true,description:"Cria figurinha usando apenas imagem, vídeo ou áudio normal anexado ou citado nesta mensagem. Use somente quando solicitado; preserva som quando possível.",schema:{type:"object",properties:{},required:[],additionalProperties:false}}),
    Object.freeze({name:"show_menu",command:"menu",category:"menu",description:"Envia o menu principal original do bot quando o dono pedir para abrir ou mostrar o menu.",schema:{type:"object",properties:{},required:[],additionalProperties:false}}),
    Object.freeze({name:"roll_dice",command:"dado",description:"Lança um dado virtual de seis faces para uma brincadeira.",schema:{type:"object",properties:{},required:[],additionalProperties:false}}),
    Object.freeze({name:"choose_option",command:"sorte",description:"Escolhe aleatoriamente uma opção de uma lista informada pelo usuário, sem dinheiro ou apostas.",schema:{type:"object",properties:{options:{type:"array",items:{type:"string",minLength:1,maxLength:80},minItems:2,maxItems:10}},required:["options"],additionalProperties:false}}),
    Object.freeze({name:"flip_coin",command:"caraoucoroa",description:"Joga cara ou coroa por diversão, sem apostas.",schema:{type:"object",properties:{},required:[],additionalProperties:false}}),
    Object.freeze({name:"random_joke",command:"piada",description:"Envia uma piada curta do bot.",schema:{type:"object",properties:{},required:[],additionalProperties:false}}),
    Object.freeze({name:"random_phrase",command:"frase",description:"Envia uma frase motivacional aleatória do bot.",schema:{type:"object",properties:{},required:[],additionalProperties:false}}),
    Object.freeze({name:"color_palette",command:"paleta",description:"Gera uma paleta de cores local, de um até seis códigos HEX informados ou solicitados pelo usuário.",schema:{type:"object",properties:{colors:{type:"array",items:{type:"string"},minItems:1,maxItems:6}},required:["colors"],additionalProperties:false}}),
    Object.freeze({name:"bar_chart",command:"grafico",description:"Gera um gráfico de barras local a partir de dados explicitamente fornecidos pelo usuário. Cada item é rótulo=valor, de 2 a 8 itens; não invente dados.",schema:{type:"object",properties:{rows:{type:"array",items:{type:"string"},minItems:2,maxItems:8}},required:["rows"],additionalProperties:false}}),
    Object.freeze({name:"style_text",command:"fancy",description:"Transforma texto em fonte decorativa. Estilos smallcaps, fullwidth ou bolinha.",schema:{type:"object",properties:{style:{type:"string",enum:["smallcaps","fullwidth","bolinha"]},text:{type:"string",minLength:1,maxLength:200}},required:["style","text"],additionalProperties:false}}),
    Object.freeze({name:"calculate",command:"calc",description:"Calcula localmente uma expressão aritmética com números, operadores + - * / e parênteses. Não execute código.",schema:{type:"object",properties:{expression:{type:"string",minLength:1,maxLength:240}},required:["expression"],additionalProperties:false}}),
    Object.freeze({name:"generate_qr",command:"qrcode",description:"Gera QR Code local de texto ou link literalmente fornecido no pedido atual. Não invente URLs nem consulte o conteúdo.",schema:{type:"object",properties:{text:{type:"string",minLength:1,maxLength:500}},required:["text"],additionalProperties:false}}),
    Object.freeze({name:"random_advice",command:"conselho",description:"Envia um conselho aleatório curto do catálogo do bot.",schema:{type:"object",properties:{},required:[],additionalProperties:false}}),
    Object.freeze({name:"motivation",command:"motivacao",description:"Envia uma mensagem motivacional curta do catálogo do bot.",schema:{type:"object",properties:{},required:[],additionalProperties:false}}),
    Object.freeze({name:"multiplication_table",command:"tabela",description:"Gera a tabuada de um inteiro de -1000 a 1000 explicitamente solicitado.",schema:{type:"object",properties:{number:{type:"string",minLength:1,maxLength:5}},required:["number"],additionalProperties:false}}),
    Object.freeze({name:"make_nickname",command:"fazernick",description:"Gera seis versões decorativas de um apelido informado pelo usuário.",schema:{type:"object",properties:{text:{type:"string",minLength:1,maxLength:80}},required:["text"],additionalProperties:false}}),
    Object.freeze({"name":"show_download_menu","command":"menudownload","category":"menu","description":"Envia o menu original de downloads, sem baixar mídia.","schema":{"type":"object","properties":{},"required":[],"additionalProperties":false}}),
    Object.freeze({"name":"show_games_menu","command":"menubrincadeiras","category":"menu","description":"Envia o menu original de brincadeiras.","schema":{"type":"object","properties":{},"required":[],"additionalProperties":false}}),
    Object.freeze({"name":"show_utilities_menu","command":"menucons","category":"menu","description":"Envia o menu original de consultas.","schema":{"type":"object","properties":{},"required":[],"additionalProperties":false}}),
    Object.freeze({"name":"show_image_effects_menu","command":"efeitosimg","category":"menu","description":"Envia o menu original de efeitos de imagem.","schema":{"type":"object","properties":{},"required":[],"additionalProperties":false}}),
    Object.freeze({"name":"query_weather","command":"clima","description":"Consulta clima atual de uma cidade explicitamente indicada no pedido; não deduza localização.","schema":{"type":"object","properties":{"city":{"type":"string","minLength":1,"maxLength":100}},"required":["city"],"additionalProperties":false}}),
    Object.freeze({"name":"translate_text","command":"traduzir","description":"Traduz texto literalmente fornecido no pedido atual, para o idioma solicitado. Não use histórico ou texto citado.","schema":{"type":"object","properties":{"language":{"type":"string","enum":["pt","en","es","fr","de","it","ja","ko","ru","ar","zh-CN"]},"text":{"type":"string","minLength":1,"maxLength":1000}},"required":["language","text"],"additionalProperties":false}}),
    Object.freeze({"name":"show_main_menu","command":"menuprincipal","category":"menu","description":"Envia o menu principal de categorias.","schema":{"type":"object","properties":{},"required":[],"additionalProperties":false}}),
    Object.freeze({"name":"show_owner_menu","command":"menudono","category":"menu","description":"Exibe menu de comandos do dono, sem executá-los.","schema":{"type":"object","properties":{},"required":[],"additionalProperties":false}}),
    Object.freeze({"name":"show_admin_menu","command":"menuadm","category":"menu","description":"Exibe o menu de administração, sem executar ações administrativas.","schema":{"type":"object","properties":{},"required":[],"additionalProperties":false}}),
    Object.freeze({"name":"show_reference_menu","command":"menuref","category":"menu","description":"Exibe o menu de referência.","schema":{"type":"object","properties":{},"required":[],"additionalProperties":false}}),
    Object.freeze({"name":"speak_text","command":"gtts","description":"Gera áudio de um texto fornecido explicitamente pelo dono para este chat, até 200 caracteres.","schema":{"type":"object","properties":{"language":{"type":"string","enum":["pt","en","es","fr","de","it","ja","ko","ru","ar"]},"text":{"type":"string","minLength":1,"maxLength":200}},"required":["language","text"],"additionalProperties":false}}),
    Object.freeze({"name":"make_sound_sticker","command":"saudio","media":"sound","description":"Cria uma figurinha sonora com o vídeo ou áudio normal anexado/citado no pedido atual.","schema":{"type":"object","properties":{},"required":[],"additionalProperties":false}}),
    Object.freeze({"name":"sticker_to_image","command":"toimg","media":"sticker","description":"Converte a figurinha normal citada em imagem PNG.","schema":{"type":"object","properties":{},"required":[],"additionalProperties":false}}),
    Object.freeze({"name":"sticker_to_video","command":"togif","media":"sticker","description":"Converte a figurinha normal citada em GIF ou vídeo com áudio.","schema":{"type":"object","properties":{},"required":[],"additionalProperties":false}}),
    Object.freeze({"name":"extract_sticker_sound","command":"somfig","media":"sticker","description":"Extrai o som da figurinha normal citada e envia uma nota de voz.","schema":{"type":"object","properties":{},"required":[],"additionalProperties":false}}),
    Object.freeze({"name":"sticker_information","command":"stickerinfo","media":"sticker","description":"Mostra informações da figurinha normal citada.","schema":{"type":"object","properties":{},"required":[],"additionalProperties":false}}),
    Object.freeze({"name":"lookup_ddd","command":"ddd","description":"Consulta o estado de um código DDD brasileiro de dois dígitos fornecido no pedido.","schema":{"type":"object","properties":{"code":{"type":"string","pattern":"^[1-9][0-9]$"}},"required":["code"],"additionalProperties":false}}),
    Object.freeze({"name":"lookup_encyclopedia","command":"wiki","description":"Consulta um resumo enciclopédico na Wikipédia em português para um termo indicado no pedido.","schema":{"type":"object","properties":{"topic":{"type":"string","minLength":1,"maxLength":120}},"required":["topic"],"additionalProperties":false}}),
    Object.freeze({"name":"calculate_age","command":"idade","description":"Calcula a idade a partir de uma data de nascimento DD/MM/AAAA fornecida no pedido.","schema":{"type":"object","properties":{"date":{"type":"string","pattern":"^\\d{1,2}[/-]\\d{1,2}[/-]\\d{4}$"}},"required":["date"],"additionalProperties":false}}),
    Object.freeze({"name":"search_movies","command":"imdb","description":"Pesquisa títulos de filmes ou séries no IMDb pelo termo explicitamente fornecido pelo usuário.","schema":{"type":"object","properties":{"topic":{"type":"string","minLength":1,"maxLength":120}},"required":["topic"],"additionalProperties":false}}),
    Object.freeze({"name":"latest_news","command":"noticias","description":"Consulta as manchetes recentes do feed público do G1; não afirma ter lido os artigos completos.","schema":{"type":"object","properties":{},"required":[],"additionalProperties":false}}),
    Object.freeze({"name":"make_text_sticker","command":"ttps","description":"Transforma texto literalmente fornecido pelo usuário em figurinha de texto.","schema":{"type":"object","properties":{"text":{"type":"string","minLength":1,"maxLength":120}},"required":["text"],"additionalProperties":false}}),
    Object.freeze({"name":"movie_details","command":"imdbinfo","description":"Consulta detalhes de um filme ou série pelo título ou ID IMDb explicitamente fornecido no pedido. Pode fornecer nota e duração observadas para comparar títulos.","schema":{"type":"object","properties":{"topic":{"type":"string","minLength":1,"maxLength":120}},"required":["topic"],"additionalProperties":false}}),
    Object.freeze({"name":"create_poll","command":"enquete","description":"Cria uma única enquete simples no chat atual quando o dono solicita expressamente, com pergunta e opções presentes na mensagem. Não use opções avançadas.","schema":{"type":"object","properties":{"question":{"type":"string","minLength":1,"maxLength":300},"options":{"type":"array","items":{"type":"string","minLength":1,"maxLength":100},"minItems":2,"maxItems":12}},"required":["question","options"],"additionalProperties":false}}),
    Object.freeze({"name":"current_group_info","command":"infogrupo","category":"admin","groupOnly":true,"description":"Consulta a quantidade de membros, administradores e estado de envio do grupo atual, sem listar contatos.","schema":{"type":"object","properties":{},"required":[],"additionalProperties":false}}),
    Object.freeze({"name":"ai_mode_status","command":"statusia","category":"ia","description":"Consulta o estado atual do modo contínuo de IA e do histórico deste chat.","schema":{"type":"object","properties":{},"required":[],"additionalProperties":false}}),
    Object.freeze({name:"bot_ping",command:"ping",description:"Executa o comando de teste de resposta do bot; não é um teste de saúde da infraestrutura.",schema:{type:"object",properties:{},required:[],additionalProperties:false}})
]);
function fail(code){return Object.assign(Error(code),{code});}
function plain(value){return value!==null&&typeof value==="object"&&[Object.prototype,null].includes(Object.getPrototypeOf(value));}
function validate(tool,args,ctx){
    if(!plain(args))throw fail("invalid_arguments");
    if(tool.name==="query_hosting"){
        if(Object.keys(args).length!==1||!Object.hasOwn(args,"view")||typeof args.view!=="string"||!Object.hasOwn(HOST_VIEWS,args.view))throw fail("invalid_arguments");
        return [args.view];
    }
    if(tool.name==="query_github"){
        if(Object.keys(args).length!==1||!Object.hasOwn(args,"view")||typeof args.view!=="string"||!Object.hasOwn(VIEWS,args.view))throw fail("invalid_arguments");
        return [args.view];
    }
    if(tool.name==="inspect_code"||tool.name==="check_code_syntax"){
        if(Object.keys(args).length!==1||!Object.hasOwn(args,"target")||typeof args.target!=="string"||!Object.hasOwn(TARGETS,args.target))throw fail("invalid_arguments");
        return [args.target];
    }
    if(tool.name==="choose_option"){
        if(Object.keys(args).length!==1||!Object.hasOwn(args,"options")||!Array.isArray(args.options)||args.options.length<2||args.options.length>10||
            args.options.some(s=>typeof s!=="string"||!s.trim()||s.length>80||/[\u0000-\u001f\u007f]/.test(s)))throw fail("invalid_arguments");
        return args.options.map(s=>s.trim());
    }
    if(tool.name==="color_palette"||tool.name==="bar_chart"){
        const palette=tool.name==="color_palette",key=palette?"colors":"rows",values=args[key];
        if(Object.keys(args).length!==1||!Array.isArray(values)||values.length<(palette?1:2)||values.length>(palette?6:8)||values.some(v=>typeof v!=="string"||v.length>50||/[\u0000-\u001f\u007f]/.test(v)))throw fail("invalid_arguments");
        const input=values.join(palette?" ":" | ");
        try{const graphics=require("./localGraphics");(palette?graphics.parsePalette:graphics.parseChart)(input);}catch{throw fail("invalid_arguments");}
        return [input];
    }
    if(tool.name==="calculate"){
        if(Object.keys(args).length!==1||typeof args.expression!=="string")throw fail("invalid_arguments");
        try{require("./safeArithmetic").calculate(args.expression);}catch{throw fail("invalid_arguments");}
        return [args.expression.trim()];
    }
    if(tool.name==="multiplication_table"){
        if(Object.keys(args).length!==1||typeof args.number!=="string"||!/^[-+]?\d{1,4}$/.test(args.number)||Math.abs(Number(args.number))>1000)throw fail("invalid_arguments");
        return [String(Number(args.number))];
    }
    if(tool.name==="make_nickname"){
        if(Object.keys(args).length!==1||typeof args.text!=="string"||!args.text.trim()||args.text.length>80||/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(args.text))throw fail("invalid_arguments");
        const text=args.text.trim();
        if(!ctx?.text?.includes(text))throw fail("invalid_arguments");
        return [text];
    }
    if(tool.name==="generate_qr"){
        if(Object.keys(args).length!==1||typeof args.text!=="string"||!args.text.trim()||args.text.length>500||/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(args.text))throw fail("invalid_arguments");
        const value=args.text.trim();
        if(typeof ctx?.text!=="string"||!ctx.text.includes(value))throw fail("invalid_arguments");
        return [value];
    }
    if(tool.name==="style_text"){
        if(Object.keys(args).length!==2||!["smallcaps","fullwidth","bolinha"].includes(args.style)||typeof args.text!=="string"||!args.text.trim()||args.text.length>200||/[\u0000-\u001f\u007f]/.test(args.text))throw fail("invalid_arguments");
        return [args.style,args.text.trim()];
    }
    if(tool.name==="query_weather"){
        if(Object.keys(args).length!==1||typeof args.city!=="string"||!args.city.trim()||args.city.length>100||! /^[\p{L}\p{M}\p{N} .,'’-]+$/u.test(args.city)||typeof ctx?.text!=="string"||!ctx.text.toLocaleLowerCase().includes(args.city.trim().toLocaleLowerCase()))throw fail("invalid_arguments");
        return [args.city.trim()];
    }
    if(tool.name==="translate_text"||tool.name==="speak_text"){
        if(Object.keys(args).length!==2||!tool.schema.properties.language.enum.includes(args.language)||typeof args.text!=="string"||!args.text.trim()||args.text.length>tool.schema.properties.text.maxLength||/[\u0000-\u001f\u007f]/.test(args.text)||typeof ctx?.text!=="string"||!ctx.text.includes(args.text.trim()))throw fail("invalid_arguments");
        return [args.language,args.text.trim()];
    }
    if(["lookup_ddd","lookup_encyclopedia","calculate_age","search_movies","movie_details","make_text_sticker"].includes(tool.name)){
        const field=tool.schema.required[0],value=args[field];
        if(Object.keys(args).length!==1||typeof value!=="string"||!value.trim()||value.length>120||/[\u0000-\u001f\u007f]/u.test(value)||typeof ctx?.text!=="string"||!ctx.text.toLocaleLowerCase().includes(value.trim().toLocaleLowerCase()))throw fail("invalid_arguments");
        if(tool.name==="lookup_ddd"&&!/^[1-9][0-9]$/.test(value))throw fail("invalid_arguments");
        if(["lookup_encyclopedia","search_movies","movie_details"].includes(tool.name)&&!/^[\p{L}\p{M}\p{N} .,'’()\-]+$/u.test(value))throw fail("invalid_arguments");
        if(tool.name==="make_text_sticker"&&(/[\p{C}%]/u.test(value)||!ctx.text.includes(value.trim())))throw fail("invalid_arguments");
        if(tool.name==="calculate_age"){
            const date=/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(value);
            if(!date)throw fail("invalid_arguments");
            const [,day,month,year]=date.map(Number),d=new Date(year,month-1,day);
            if(year<1900||d>new Date()||d.getFullYear()!==year||d.getMonth()!==month-1||d.getDate()!==day)throw fail("invalid_arguments");
        }
        return [value.trim()];
    }
    if(tool.name==="create_poll"){
        const text=ctx?.text;
        const literal=value=>typeof value==="string"&&value===value.trim()&&value.length>0&&!/[\p{C}|;]|--|::|https?:\/\//iu.test(value)&&typeof text==="string"&&text.includes(value);
        if(Object.keys(args).length!==2||!literal(args.question)||args.question.length>300||/^(?:avancada|avançada|advanced)\b/iu.test(args.question)||!Array.isArray(args.options)||args.options.length<2||args.options.length>12||args.options.some(v=>!literal(v)||v.length>100)||new Set(args.options.map(v=>v.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase())).size!==args.options.length||!/\b(?:enquete|poll)\b/iu.test(text))throw fail("invalid_arguments");
        return [[args.question,...args.options].join(" | ")];
    }
    if(Object.keys(args).length)throw fail("invalid_arguments");
    return [];
}

// Never unwrap view-once or disappearing media for AI tools.
function hasStickerMedia(ctx){
    const msg=ctx?.message;
    if(!ctx||!msg?.key||msg.key.remoteJid!==ctx.chat)return false;
    const root=msg.message;
    if(!root||typeof root!=="object"||Array.isArray(root))return false;
    const kinds=["imageMessage","videoMessage","audioMessage"];
    const allowed=["conversation","extendedTextMessage",...kinds];
    const inspect=content=>{
        if(!content||typeof content!=="object"||Array.isArray(content)||Object.keys(content).some(k=>!allowed.includes(k)&&k!=="messageContextInfo"))return false;
        for(const kind of kinds){
            const m=content[kind];
            if(!m)continue;
            if(m.viewOnce||m.contextInfo?.expiration||m.contextInfo?.ephemeralSettingTimestamp)return false;
            const bytes=Number(m.fileLength);
            if(!Number.isSafeInteger(bytes)||bytes<=0||bytes>10*1024*1024)return false;
            if(kind!=="imageMessage"&&(!Number.isFinite(Number(m.seconds))||Number(m.seconds)<=0||Number(m.seconds)>30))return false;
        }
        return true;
    };
    if(!inspect(root))return false;
    const infos=Object.values(root).map(m=>m?.contextInfo).filter(Boolean);
    if(infos.some(i=>i.expiration||i.ephemeralSettingTimestamp))return false;
    const quotes=infos.filter(i=>i.quotedMessage);
    if(quotes.length>1)return false;
    let quoted;
    if(quotes.length){
        const info=quotes[0];
        if(!info.stanzaId||(info.remoteJid&&info.remoteJid!==ctx.chat)||!inspect(info.quotedMessage))return false;
        quoted=info.quotedMessage;
    }
    // The legacy sticker implementation accepts current image/video and quoted image/video/audio.
    return !!(root.imageMessage||root.videoMessage||quoted?.imageMessage||quoted?.videoMessage||quoted?.audioMessage);
}

// Media tools operate only on the ordinary payload addressed in this turn.
function hasOrdinaryMedia(ctx,kind){
    const ordinary=require("./aiOrdinaryContext").ordinary;
    const m=ctx?.message?.message,key=ctx?.message?.key;
    if(!ordinary(m)||key?.remoteJid!==ctx.chat||key.fromMe!==false)return false;
    const infos=Object.values(m).map(x=>x?.contextInfo).filter(Boolean);
    if(infos.some(x=>x.expiration||x.ephemeralSettingTimestamp))return false;
    const quotes=infos.filter(x=>x.quotedMessage);
    if(quotes.length>1)return false;
    const q=quotes[0],quoted=q?.quotedMessage;
    if(q&&(!q.stanzaId||(q.remoteJid&&q.remoteJid!==ctx.chat)||!ordinary(quoted)))return false;
    const safe=(node,{timed=false}={})=>{
        if(!node||node.viewOnce||node.contextInfo?.expiration||node.contextInfo?.ephemeralSettingTimestamp)return false;
        const size=Number(node.fileLength);
        return Number.isSafeInteger(size)&&size>0&&size<=10*1024*1024&&(!timed||(Number.isFinite(Number(node.seconds))&&Number(node.seconds)>0&&Number(node.seconds)<=30));
    };
    if(kind==="sound"){
        // Existing kit handles quoted audio and direct/quoted video. Reject
        // competing payloads so a request for sound cannot select an image.
        if(m.imageMessage||quoted?.imageMessage)return false;
        const sources=[m.videoMessage,quoted?.videoMessage,quoted?.audioMessage].filter(Boolean);
        return sources.length===1&&safe(sources[0],{timed:true})&&sources[0].gifPlayback!==true&&hasStickerMedia(ctx);
    }
    if(kind==="sticker"){
        if(!quoted||m.imageMessage||m.videoMessage||m.audioMessage)return false;
        const inner=quoted.audioStickerMessage?.message;
        if(inner&&!ordinary(inner))return false;
        const nodes=[quoted.stickerMessage,inner?.stickerMessage].filter(Boolean);
        if(nodes.length!==1||Object.keys(quoted).some(k=>!["stickerMessage","audioStickerMessage","messageContextInfo"].includes(k)))return false;
        if(inner&&Object.keys(inner).some(k=>!["stickerMessage","messageContextInfo"].includes(k)))return false;
        const sticker=nodes[0];
        return safe(sticker)&&(!sticker.audioMessage||safe(sticker.audioMessage,{timed:true}));
    }
    return false;
}

function createRegistry({loader,runCommand}){
    assert.equal(typeof loader?.get,"function");
    assert.equal(typeof runCommand,"function");
    function available(tool,ctx){
        if(tool.groupOnly&&ctx.isGroup!==true)return false;
        if(tool.developer&&!developerAllowed(ctx))return false;
        if(tool.privateOnly && (ctx.isGroup || !/^[0-9]+@(s\.whatsapp\.net|lid)$/.test(ctx.chat)))return false;
        if(tool.media===true&&!hasStickerMedia(ctx))return false;
        if(typeof tool.media==="string"&&!hasOrdinaryMedia(ctx,tool.media))return false;
        const command=loader.get(tool.command);
        return command?.category===(tool.category||"member")&&typeof command.execute==="function";
    }
    function validateRequest(ctx,request){
        if(ctx?.isOwner!==true)throw fail("forbidden");
        if(!plain(request)||Object.keys(request).length!==2||!Object.hasOwn(request,"name")||!Object.hasOwn(request,"arguments"))throw fail("invalid_request");
        const tool=TOOLS.find(t=>t.name===request.name);
        if(!tool||!available(tool,ctx))throw fail("unknown_tool");
        return validate(tool,request.arguments,ctx);
    }
    return {
        validateRequest,
        catalog(ctx){
            if(ctx?.isOwner!==true)return [];
            return TOOLS.filter(tool=>available(tool,ctx)).map(tool=>{
                const command=loader.get(tool.command);
                const declared=Array.isArray(command.name)?command.name:[command.name];
                const aliases=[...new Set([tool.command,...declared.filter(name=>typeof name==="string"&&/^[a-z][a-z0-9_-]{0,39}$/.test(name)&&loader.get(name)===command)])];
                return {name:tool.name,command:tool.command,aliases,description:tool.description,parameters:structuredClone(tool.schema)};
            });
        },
        list(ctx){
            if(ctx?.isOwner!==true)return [];
            return TOOLS.filter(tool=>available(tool,ctx)).map(({name,description,schema})=>({name,description,parameters:structuredClone(schema)}));
        },
        async execute(ctx,request){
            // Context must originate from the trusted message handler, never from model arguments.
            if(ctx?.isOwner!==true)throw fail("forbidden");
            if(typeof ctx.chat!=="string"||typeof ctx.sender!=="string"||!ctx.message?.key?.id||
               (ctx.message.key.remoteJid!==undefined&&ctx.message.key.remoteJid!==ctx.chat)||ctx.message.key.fromMe!==false||typeof ctx.prefix!=="string"||!ctx.prefix||
               !ctx.sock||ctx.isGroup!==ctx.chat.endsWith("@g.us"))throw fail("invalid_context");
            if(!plain(request)||Object.keys(request).length!==2||!Object.hasOwn(request,"name")||!Object.hasOwn(request,"arguments"))throw fail("invalid_request");
            const tool=TOOLS.find(t=>t.name===request.name);
            if(!tool||!available(tool,ctx))throw fail("unknown_tool");
            const args=validate(tool,request.arguments,ctx);
            // Never merge model-supplied identity, destination or permissions into this context.
            const commandCtx={...ctx,command:tool.command,args,aiToolCall:true,text:ctx.prefix+tool.command+(args.length?" "+args.join(" "):""),customReactionSent:false,customReactionEmoji:null};
            const result=await runCommand(commandCtx);
            const status=["completed","handled_error"].includes(result?.status)?result.status:"unconfirmed";
            const observed=status==="completed"?require("./aiToolResult").validateResult(tool.name,result.result):null;
            const evidence=status==="completed"?require("./aiToolResult").validateEvidence(tool.name,result?.evidence):null;
            const reason=status==="handled_error"?require("./aiToolResult").validateFailure(result?.reason):null;
            return {tool:tool.name,status,...(reason?{reason}:{}),...(evidence?{evidence}:{}),...(observed&&(tool.name!=="choose_option"||observed.value<=args.length)?{result:observed}:{})};
        }
    };
}
let singleton;
function getRegistry(){
    if(!singleton)singleton=createRegistry({loader:require("../core/loader"),runCommand:require("../core/commandRunner")});
    return singleton;
}
module.exports={createRegistry,getRegistry,hasStickerMedia,hasOrdinaryMedia};
