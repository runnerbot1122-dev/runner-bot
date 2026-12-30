const {loader: sdkLoader}=require("../utils/gitplogSdkProfile");

const Pino = require("pino");
const logger = require("../utils/logger");
const handler = require("./handler");
const { executarParticipantes } = require("./../events");
const { isVisualizarAtivo, getSetting } = require("../utils/groups");
const messageStore = require("../database/messageStore");
const { enviarAntideleteParaDono } = require("../utils/antideleteSender");
const { getSoundStickerKit, serializarClip } = require("../utils/soundStickerKit");
const scheduler = require("./scheduler");
const {lifecycle}=require("./processLifecycle");
const {vaultMode,openManagedVaultAuth}=require("./vaultAuthRuntime");

const pareamentosSolicitados = new Set();
const numerosPareamento = new Map();
const leiturasNumeroPareamento = new Map();

// 🛡️ FILTRO ANTI-DUPLICAÇÃO GLOBAL
const mensagensProcessadas = new Set();
// The experimental codec is process-wide. Never start another session in a patched process.
const connectionSessionIds = new Set();
let pollCanarySession = null;

function erroConfiguracaoPareamento(mensagem){
    const erro = new Error(mensagem);
    erro.pairingConfiguration = true;
    return erro;
}

function normalizarNumeroPareamento(valor){
    const texto = String(valor ?? "").trim();
    if(!/^\+?\d[\d\s()-]*\d$/.test(texto)){
        throw erroConfiguracaoPareamento("Número de telefone para pareamento inválido");
    }
    const numero = texto.replace(/[+()\s-]/g, "");
    if(!/^\d{8,15}$/.test(numero)){
        throw erroConfiguracaoPareamento("Número de telefone para pareamento inválido");
    }
    return numero;
}

function socketAindaAtual(sock, geracao, cicloVida){
    return typeof cicloVida.socketAindaAtual !== "function"
        || cicloVida.socketAindaAtual(sock, geracao) !== false;
}

function lerNumeroNoTerminal(id){
    if(!process.stdin?.isTTY || !process.stdout?.isTTY){
        throw erroConfiguracaoPareamento("Pareamento numérico exige terminal interativo local; operação interrompida");
    }
    const leituraExistente = leiturasNumeroPareamento.get(id);
    if(leituraExistente) return leituraExistente;

    const leitura = new Promise((resolve, reject) => {
        let readline;
        let concluida = false;
        try{
            readline = require("readline").createInterface({
                input: process.stdin,
                output: process.stdout
            });
            const encerrar = (callback) => (valor) => {
                if(concluida) return;
                concluida = true;
                try{ readline.close(); } catch(erro){}
                callback(valor);
            };
            readline.on("error", encerrar(reject));
            readline.question("Digite seu número: ", encerrar(resolve));
        }
        catch(erro){
            if(readline){ try{ readline.close(); } catch(closeErro){} }
            reject(erro);
        }
    }).finally(() => {
        leiturasNumeroPareamento.delete(id);
    });

    leiturasNumeroPareamento.set(id, leitura);
    return leitura;
}

async function obterNumeroPareamento(id, cicloVida){
    if(cicloVida.numeroPareamento){
        return normalizarNumeroPareamento(cicloVida.numeroPareamento);
    }
    const numeroExistente = numerosPareamento.get(id);
    if(numeroExistente) return numeroExistente;

    let entrada;
    try{
        entrada = await lerNumeroNoTerminal(id);
    }
    catch(erro){
        if(erro?.pairingConfiguration === true) throw erro;
        throw erroConfiguracaoPareamento("Falha ao ler número para pareamento");
    }
    const numero = normalizarNumeroPareamento(entrada);
    numerosPareamento.set(id, numero);
    return numero;
}

async function solicitarPareamento(id, sock, state, cicloVida, geracao){
    if(state?.creds?.registered === true){
        pareamentosSolicitados.delete(id);
        numerosPareamento.delete(id);
        return;
    }
    if(pareamentosSolicitados.has(id)) return;

    // 🆕 Só exige TTY quando o número NÃO vier do cicloVida (modo servidor)
    const numeroExterno = Boolean(cicloVida.numeroPareamento);
    if(!numeroExterno && (!process.stdin?.isTTY || !process.stdout?.isTTY)){
        throw erroConfiguracaoPareamento("Pareamento numérico exige terminal interativo local; operação interrompida");
    }

    if(!socketAindaAtual(sock, geracao, cicloVida)){
        pareamentosSolicitados.delete(id);
        return;
    }

    pareamentosSolicitados.add(id);
    let numero, codigo;
    try{
        numero = await obterNumeroPareamento(id, cicloVida);
        if(!socketAindaAtual(sock, geracao, cicloVida)){
            pareamentosSolicitados.delete(id);
            return;
        }
        
        // 🆕 ATRASO CRUCIAL: Espera 3 segundos para o socket conectar no WhatsApp antes de pedir o código
        await new Promise(resolve => setTimeout(resolve, 3000)); 
        
        codigo = await sock.requestPairingCode(numero);
    }
    catch(erro){
        pareamentosSolicitados.delete(id);
        // 🆕 avisa o servidor que falhou
        if(typeof cicloVida.aoFalhar === "function"){
            try{ cicloVida.aoFalhar(erro); } catch(e){}
        }
        if(erro?.pairingConfiguration === true) throw erro;
        logger.error("Falha ao solicitar código de pareamento");
        return;
    }

    try{
        if(!socketAindaAtual(sock, geracao, cicloVida)){
            pareamentosSolicitados.delete(id);
            return;
        }
        // 🆕 entrega via callback se existir; senão, imprime no terminal
        if(typeof cicloVida.aoReceberCodigo === "function"){
            cicloVida.aoReceberCodigo(codigo, numero);
        } else {
            process.stdout.write(`\nCódigo de pareamento: ${codigo}\n`);
        }
    }
    catch(erro){
        pareamentosSolicitados.delete(id);
        logger.error("Falha ao exibir código de pareamento no terminal local");
    }
}

function registrarErroListener(contexto, erro) {
    const detalhe = erro?.message || String(erro);
    logger.error(`${contexto}: ${detalhe}`);
}

async function iniciarConexao(id, cicloVida = {}){
    const {runtime:sdkRuntime,sdk,factory:makeWASocket}=sdkLoader.load({sessionId:id,purpose:"live"});
    const {useMultiFileAuthState,DisconnectReason,fetchLatestWaWebVersion,downloadMediaMessage,normalizeMessageContent}=sdk;
    try{require("../utils/gitplogLocalAuth").assertRegisteredAuth(sdkRuntime.authPath);}catch{throw erroConfiguracaoPareamento("GITPLOG_LOCAL_AUTH_INVALID");}
    if(pollCanarySession!==null&&pollCanarySession!==id){
        throw erroConfiguracaoPareamento("Modo experimental de enquete exige processo de sessão única; reinicie sem o modo para abrir outras sessões");
    }
    connectionSessionIds.add(id);
    try {
        // Carrega o kit uma única vez e aplica o patch no mesmo Baileys usado pelo socket.
        await getSoundStickerKit();
    } catch (erro) {
        // Uma falha opcional no kit não deve impedir o bot original de se conectar.
        console.error("[FIG-SOM] Integração indisponível; conexão normal continuará:", erro.message);
    }

    console.log("Entrou na conexão:", id);
    console.log("[DIAG-BOOT] connection.js atualizado foi carregado");

    const { version } = await fetchLatestWaWebVersion({});
    console.log("Versão WhatsApp:", version);

    const remote=vaultMode();
    if(remote&&remote.id!==id)throw erroConfiguracaoPareamento("AUTH_SESSION_ID_MISMATCH");
    let managed=null;
    if(remote){
        try{
            managed=await openManagedVaultAuth({
                namespace:remote.namespace,
                baileys:sdk,
                onFatal:()=>{
                    console.error("[AUTH] Falha de persistência ou bloqueio; encerrando processo.");
                    process.exit(1);
                }
            });
        }catch(error){
            if(["AUTH_STATE_MISSING","AUTH_SESSION_UNREGISTERED","AUTH_STATE_INVALID","VAULT_KEY_INVALID","VAULT_URL_INVALID","VAULT_API_KEY_INVALID","AUTH_CODEC_UNAVAILABLE"].includes(error?.code||error?.message)){
                throw erroConfiguracaoPareamento("Sessão remota indisponível; requer preparação autorizada.");
            }
            throw error;
        }
    }
    const {state,saveCreds}=managed||await useMultiFileAuthState(sdkRuntime.authPath);
    if(state?.creds?.registered!==true)throw erroConfiguracaoPareamento("GITPLOG_LOCAL_AUTH_INVALID");
    try {

    const groupMetadataCache = new Map();
    let pollCanary = null;
    if(process.env.BOT_DEV_POLL_ACCEPTANCE === "true" && process.env.BOT_DEV_POLL_TEST_SESSION === id){
        try{
            if(connectionSessionIds.size!==1)throw Error("multi_session_process");
            pollCanary=require("../utils/aiPollCanary").configureConnection({id,state,baileys:sdk});
            if(pollCanary)pollCanarySession=id;
        }catch(error){
            // Only predefined diagnostic codes are safe to log; never log credentials,
            // JIDs, environment values, stack traces, or raw exception text.
            const known=new Set(["multi_session_process","invalid_canary_config","invalid_test_accounts","canary_requires_existing_test_sender","canary_config_changed_restart_required","codec_version_unverified","codec_unavailable","offline_only"]);
            const reason=known.has(error?.message)?error.message:"unexpected_canary_initialization_error";
            console.warn("[POLL-TEST] Modo experimental indisponível; nenhuma enquete de teste habilitada. Motivo: "+reason);
        }
    }

    const sock = await makeWASocket({
        auth: state,
        logger: Pino({ level: "silent" }),
        browser: ["Ubuntu", "Chrome", "20.0.04"],
        version,
        ...(pollCanary ? {getMessage:pollCanary.getMessage} : {}),
        cachedGroupMetadata: async (jid) => {
            if (groupMetadataCache.has(jid)) {
                return groupMetadataCache.get(jid);
            }
            const metadata = await sock.groupMetadata(jid);
            groupMetadataCache.set(jid, metadata);
            setTimeout(() => groupMetadataCache.delete(jid), 5 * 60 * 1000);
            return metadata;
        }
    });

    const geracao = cicloVida.geracao;

    if(
        typeof cicloVida.registrarSocket === "function" &&
        cicloVida.registrarSocket(sock, geracao) === false
    ){
        if(managed){managed.abort();throw Error("AUTH_SOCKET_OBSOLETE");}
        try{ sock.ws?.close?.(); }
        catch(e){ console.error("Falha ao fechar socket obsoleto:", e.message); }
        return sock;
    }

    const gitplogMenuBinding=require("../utils/gitplogMenuCard").menuBindings.bind({socket:sock,factory:makeWASocket});
    const gitplogPilotBinding=require("../utils/gitplogTablePilot").pilot.bind({socket:sock,factory:makeWASocket,sessionId:id,managed});
    const gitplogPollBinding=sdkRuntime.provider==="gitplog"?require("../utils/gitplogPublicPoll").registry.bind({socket:sock,sdk,factory:makeWASocket,sessionId:id,provider:sdkRuntime.provider}):null;
    const pollCanaryBinding=pollCanary?.bind(sock);
    let nativePollBinding=null;
    if(process.env.BOT_DEV_POLL_NATIVE_BASELINE==="true" && process.env.BOT_DEV_POLL_ACCEPTANCE!=="true" && process.env.BOT_DEV_POLL_TEST_SESSION===id){
        try{
            const baseline=require("../utils/aiPollNativeBaseline").configureNative({id,state,baileys:sdk,report:phase=>console.log("[POLL-BASE] "+phase)});
            nativePollBinding=baseline?.bind(sock);
            if(nativePollBinding)console.log("[POLL-BASE] Controle nativo preparado; codec experimental desativado.");
        }catch{
            console.warn("[POLL-BASE] Controle nativo indisponível.");
        }
    }
    if(nativePollBinding){
        sock.ev.on("message-receipt.update",list=>nativePollBinding.receipts(list));
    }

    sock.ev.on("creds.update", async (...args) => {
        try { await saveCreds(...args); }
        catch (erro) { registrarErroListener("Falha ao salvar credenciais", erro); }
    });

    sock.ev.on("group-participants.update", lifecycle.track(async (update) => {
        if(socketAindaAtual(sock, geracao, cicloVida))require("../utils/aiMetaConversation").participantUpdate({sock,chat:update?.id,sessionId:id},update);
        console.log("[DIAG-PARTICIPANTES] Evento recebido:", {
            id: update?.id,
            action: update?.action,
            author: update?.author,
            participants: update?.participants
        });

        try {
            await executarParticipantes(sock, update);
        } catch (erro) {
            registrarErroListener("Falha ao processar participantes", erro);
        }
    }));

    sock.ev.on("group.join-request", lifecycle.track(async (update) => {
    try {
        const { id, participant, action } = update;
        if (action !== "created") return;

        const { isMaster } = require("../utils/permissions");
        const { getUserByLid } = require("../utils/users");
        
        let ehMestre = isMaster(participant);
        let phoneNumber = participant;

        if (!ehMestre && participant.endsWith("@lid")) {
            const dbUser = getUserByLid(participant);
            if (dbUser && dbUser.jid && isMaster(dbUser.jid)) {
                ehMestre = true;
                phoneNumber = dbUser.jid;
            }
        }

        if (ehMestre) {
            console.log(`[MESTRE] Forçando entrada de ${phoneNumber}...`);
            try {
                // Tenta adicionar o número real diretamente (força a entrada)
                await sock.groupParticipantsUpdate(id, [phoneNumber], "add");
                console.log("[MESTRE] ✅ Adicionado com sucesso via add!");
            } catch (e) {
                console.log("[MESTRE] ❌ Falha no add:", e.message);
            }
        }
    } catch (e) {
        console.error("[JOIN-REQUEST] Erro:", e.message);
    }
}));

    sock.ev.on("messages.update", lifecycle.track(async (updates) => {
        nativePollBinding?.updates(updates);
        if (JSON.stringify(updates).includes("call")) {
            console.log("[ESPIAO UPDATE] Chegou algo com 'call':", JSON.stringify(updates, null, 2));
        }

        for (const u of updates) {
            if(socketAindaAtual(sock, geracao, cicloVida)&&u.key&&u.update?.message){
                const bridge=require("../utils/aiMetaConversation");
                // Only a previously observed live platform ID is eligible.
                const candidate={sock,chat:u.key.remoteJid,sessionId:id,message:{key:u.key,message:u.update.message}};
                if(bridge.metaIdentity(candidate))await bridge.complete(candidate);
            }
            const proto = u.update?.message?.protocolMessage;

            if (proto && (proto.type === 0 || proto.type === "REVOKE")) {
                const chat = u.key?.remoteJid;
                if (chat && chat.endsWith("@g.us")) {
                    const ativo = isVisualizarAtivo(chat);
                    if (ativo) {
                        await enviarAntideleteParaDono(sock, proto.key?.id, chat);
                    }
                }
            }
        }
    }));

    sock.ev.on("messages.upsert", lifecycle.track(async (update) => {
        try {
            const messages = update?.messages;
            const type = update?.type;

            if (!Array.isArray(messages)) return;

            for (const m of messages) {
                if (!m.key || !m.key.id) continue;

                // 🛡️ FILTRO ANTI-DUPLICAÇÃO
                if (mensagensProcessadas.has(m.key.id)) {
                    // A live notification may supply text after a metadata-only event.
                    // The bridge checks its own pending IDs and preserves deduplication.
                    if(type==="notify"&&socketAindaAtual(sock, geracao, cicloVida)){
                        const bridge=require("../utils/aiMetaConversation");
                        await bridge.complete({sock,chat:m.key.remoteJid,message:m,sessionId:id});
                    }
                    continue;
                }
                
                const metaBridge=require("../utils/aiMetaConversation");
                const metaContext={sock,chat:m.key.remoteJid,message:m,sessionId:id};
                // Active-session structural counters only; never replay append/history events.
                if(socketAindaAtual(sock, geracao, cicloVida))metaBridge.observe(metaContext,type);
                if (type !== "notify") continue;

                // Opt-in structural observation before handler normalization; no raw retention.
                if(socketAindaAtual(sock, geracao, cicloVida)){
                    try{require("../utils/aiRichObserver").observer.capture(sock,m);}catch{}
                }

                // Se passou pelo filtro e é notify, guarda no cache
                mensagensProcessadas.add(m.key.id);

                // Limpa o cache para não estourar a memória (mantém as últimas 2000)
                if (mensagensProcessadas.size > 2000) {
                    const primeiro = mensagensProcessadas.values().next().value;
                    mensagensProcessadas.delete(primeiro);
                }

                // Dispatch verified platform participants before human cache normalization.
                if(metaBridge.metaIdentity(metaContext)){
                    if(socketAindaAtual(sock, geracao, cicloVida))await metaBridge.handle(metaContext);
                    continue;
                }
                const proto = m.message?.protocolMessage;

                if (proto && (proto.type === 0 || proto.type === "REVOKE")) {
                    const chat = m.key.remoteJid;
                    if (chat && chat.endsWith("@g.us") && isVisualizarAtivo(chat)) {
                        console.log(`[DIAG-UPSERT] Revogação detectada. ID: ${proto.key?.id}`);
                        await enviarAntideleteParaDono(sock, proto.key?.id, chat);
                    }
                    continue;
                }

                if (m.key.remoteJid?.endsWith("@g.us") && m.key.id && !m.key.fromMe) {
                    const msgBruta = m.message;
                    const msgDesembrulhada = normalizeMessageContent(msgBruta);

                    if (msgDesembrulhada) {
                        const isViewOnce = Boolean(
                            msgBruta?.viewOnceMessage ||
                            msgBruta?.viewOnceMessageV2 ||
                            msgBruta?.viewOnceMessageV2Extension
                        );

                        const textoCache =
                            msgDesembrulhada.conversation ||
                            msgDesembrulhada.extendedTextMessage?.text ||
                            msgDesembrulhada.imageMessage?.caption ||
                            msgDesembrulhada.videoMessage?.caption ||
                            msgBruta?.viewOnceMessageV2?.message?.imageMessage?.caption ||
                            msgBruta?.viewOnceMessageV2?.message?.videoMessage?.caption ||
                            (isViewOnce ? "[Visualização Única]" : "[Mídia]");

                        const paraSalvar = {
                            text: textoCache,
                            sender: m.key.participant || m.key.remoteJid,
                            timestamp: Date.now(),
                            mediaBuffer: null,
                            mediaType: null,
                            isViewOnce: isViewOnce
                        };

                        if (msgDesembrulhada.imageMessage) paraSalvar.mediaType = "image";
                        else if (msgDesembrulhada.videoMessage) paraSalvar.mediaType = "video";
                        else if (msgDesembrulhada.audioMessage) paraSalvar.mediaType = "audio";

                        let stickerOriginal = null;
                        try {
                            const kit = await getSoundStickerKit();
                            stickerOriginal = kit.stickerOf(msgDesembrulhada);
                            if (stickerOriginal) paraSalvar.mediaType = "sticker";
                        } catch (erroKit) {
                            // Não interrompe o cache normal caso o suporte opcional não esteja disponível.
                        }

                        if (paraSalvar.mediaType) {
                            try {
                                if (paraSalvar.mediaType === "sticker" && stickerOriginal) {
                                    const kit = await getSoundStickerKit();
                                    paraSalvar.mediaBuffer = await kit.downloadMedia(stickerOriginal, "sticker");
                                    paraSalvar.stickerSound = serializarClip(await kit.getStickerSound(stickerOriginal));
                                } else {
                                    paraSalvar.mediaBuffer = await downloadMediaMessage(
                                        { message: msgDesembrulhada, key: m.key },
                                        "buffer",
                                        {},
                                        { logger: console, reuploadRequest: sock.updateMediaMessage }
                                    );
                                }
                                console.log(`[DIAG-CACHE] ✅ ${paraSalvar.mediaType} salvo (${paraSalvar.mediaBuffer?.length || 0} bytes) | ViewOnce: ${isViewOnce}`);
                            } catch (e) {
                                console.log(`[DIAG-CACHE] ⚠️ Falha ao baixar ${paraSalvar.mediaType}: ${e.message}`);
                            }
                        }

                        messageStore.save(m.key.id, paraSalvar);

                        const todosIds = new Set();
                        todosIds.add(m.key.id);

                        const wrapper = msgBruta?.viewOnceMessageV2 || msgBruta?.viewOnceMessageV2Extension || msgBruta?.viewOnceMessage;
                        if (wrapper?.message?.messageContextInfo?.stanzaId) todosIds.add(wrapper.message.messageContextInfo.stanzaId);

                        const mediaCtx = msgDesembrulhada.imageMessage?.messageContextInfo || msgDesembrulhada.videoMessage?.messageContextInfo;
                        if (mediaCtx?.stanzaId) todosIds.add(mediaCtx.stanzaId);

                        if (msgBruta?.messageContextInfo?.stanzaId) todosIds.add(msgBruta.messageContextInfo.stanzaId);

                        for (const idExtra of todosIds) {
                            if (idExtra !== m.key.id) {
                                messageStore.save(idExtra, paraSalvar);
                            }
                        }
                    }
                }

                if (m.key.remoteJid?.endsWith("@newsletter")) {
                    if (!m.key.server_id) continue;
                    const { salvarMensagemCanal } = require("../utils/channelStore");
                    salvarMensagemCanal({
                        key: m.key,
                        serverId: m.key.server_id,
                        message: m.message,
                        timestamp: m.messageTimestamp
                    });
                    continue;
                }

                await handler(sock, m, { sessionId: id });
            }
        } catch (erro) {
            registrarErroListener("Falha ao processar mensagem", erro);
        }
    }));

    let remoteClosing=false;
    sock.ev.on("connection.update", (update)=>{
        const { connection, lastDisconnect } = update;
        console.log("STATUS:", update.connection);

        if(connection === "open"){
            if(managed){
                if(remoteClosing)return;
                try{managed.assertActive();}catch{return;}
            }
            let aceito = true;
            if(typeof cicloVida.aoAbrir === "function"){
                aceito = cicloVida.aoAbrir(sock, geracao) !== false;
            }
            if(aceito){
                gitplogMenuBinding?.open();
                gitplogPilotBinding?.open();
                gitplogPollBinding?.open();
                pollCanaryBinding?.open();
                nativePollBinding?.open();
                scheduler.registerSession(id, sock);
                require("../utils/altareSupervisorDelivery").delivery.open(sock);
                logger.success(`${id} conectado`);
            }
        }

        if(connection === "close"){
            gitplogMenuBinding?.close();
            gitplogPilotBinding?.close();
            gitplogPollBinding?.close();
            pollCanaryBinding?.close();
            nativePollBinding?.close();
            console.log("ERRO CONEXÃO:", lastDisconnect?.error);
            const erro = lastDisconnect?.error?.output?.statusCode;
            const loggedOut = erro === DisconnectReason.loggedOut;
            scheduler.unregisterSession(id, sock);
            require("../utils/altareSupervisorDelivery").delivery.close(sock);
            if(loggedOut) logger.error("Sessão deslogada.");
            else logger.info("Reconectando sessão...");
            const notify=()=>{
                if(typeof cicloVida.aoFechar === "function"){
                    cicloVida.aoFechar({ socket: sock, geracao, statusCode: erro, loggedOut });
                }
            };
            if(managed){
                if(remoteClosing)return;
                remoteClosing=true;
                (async()=>{
                    if(loggedOut){
                        state.creds.registered=false;
                        await saveCreds();
                    }
                    await managed.close();
                    notify();
                })().catch(()=>managed.abort());
            }else notify();
        }
    });

    // This migration uses an existing registered local account only. Never request a new pairing code.
    if(state?.creds?.registered!==true){try{sock.end?.();}catch{}throw erroConfiguracaoPareamento("GITPLOG_LOCAL_AUTH_INVALID");}
    return sock;
    }catch(error){
        if(managed)managed.abort();
        throw error;
    }
}

module.exports = iniciarConexao;
