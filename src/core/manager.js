console.log("Manager carregado!");

const fs = require("fs");
const path = require("path");

const iniciarConexao = require("./connection");
const config = require("../config/config");
const { obterEstado } = require("./restartState");
const {lifecycle}=require("./processLifecycle");
const atualizarYtdlp = require("../utils/atualizarYtdlp"); // 🤖 NOVO: Importação do auto-update

const TEMPO_RECONEXAO = 5000;
const {vaultMode}=require("./vaultAuthRuntime");
const remoteAuth=vaultMode();
const {altareBootOptions}=require("./altareBootOptions");
const altareBoot=altareBootOptions(process.env,config.sessionName);

const {selectPollCanaryBoot}=require("./pollCanaryBoot");
const pollBoot=selectPollCanaryBoot({sessionsDir:path.join(__dirname,"..","sessions")});
const restrictedPollSession=pollBoot.mode==="single"?pollBoot.id:null;
if(pollBoot.mode==="blocked"){
    process.env.BOT_DEV_POLL_ACCEPTANCE="false";
    console.warn("[POLL-TEST] Inicialização experimental bloqueada; boot normal sem codec experimental.");
}
function assertPollSession(id){
    if(altareBoot&&id!==altareBoot.id){
        const error=Error("ALTARE_SESSION_MISMATCH");error.pairingConfiguration=true;throw error;
    }
    if(remoteAuth&&id!==remoteAuth.id){
        const error=Error("AUTH_SESSION_ID_MISMATCH");error.pairingConfiguration=true;throw error;
    }
    if(restrictedPollSession!==null&&id!==restrictedPollSession){
        const error=Error("Modo experimental exige uma única sessão");
        error.pairingConfiguration=true;
        throw error;
    }
}

// A referência do socket vive no estado por sessão; este objeto mantém a API
// de leitura usada pelo restante do projeto sem criar um segundo mapa.
const bots = Object.freeze({
    get(id) {
        return obterEstado(id).socket || undefined;
    },
    has(id) {
        return Boolean(obterEstado(id).socket);
    }
});

function cancelarTemporizador(estado) {
    if (estado.temporizador !== null) {
        clearTimeout(estado.temporizador);
        estado.temporizador = null;
        estado.tipoTemporizador = null;
    }
}

function fecharSocket(sock, contexto) {
    try {
        const resultado = sock?.ws?.close?.();

        if (resultado && typeof resultado.catch === "function") {
            resultado.catch((erro) => {
                console.error(`Falha ao fechar socket (${contexto}):`, erro.message);
            });
        }
    } catch (erro) {
        console.error(`Falha ao fechar socket (${contexto}):`, erro.message);
    }
}

function agendarConexao(id, tipo) {
    if(lifecycle.stopping)return;
    const estado = obterEstado(id);

    if (tipo === "auto" && estado.deslogado) return;

    if (estado.tentativa) {
        if (tipo === "manual") estado.reinicioAposTentativa = true;
        else estado.reconexaoAposTentativa = true;
        return;
    }

    if (estado.temporizador !== null) {
        if (estado.tipoTemporizador === "manual" || estado.tipoTemporizador === tipo) {
            return;
        }

        cancelarTemporizador(estado);
    }

    const geracao = estado.geracao;
    let temporizador;

    temporizador = setTimeout(() => {
        if (estado.temporizador !== temporizador) return;

        estado.temporizador = null;
        estado.tipoTemporizador = null;

        if (estado.geracao !== geracao) return;
        if (tipo === "auto" && estado.deslogado) return;

        estado.reinicioAposTentativa = false;
        estado.reconexaoAposTentativa = false;

        Promise.resolve()
            .then(() => {
                let operacao;

                try {
                    operacao = criarBot(id);
                } catch (erro) {
                    if (tipo === "manual") estado.reinicioManualAtivo = false;
                    throw erro;
                }

                const geracaoTentativa = estado.geracao;

                if (tipo === "manual") {
                    return Promise.resolve(operacao).finally(() => {
                        if (
                            estado.geracao === geracaoTentativa &&
                            estado.tentativa === null
                        ) {
                            estado.reinicioManualAtivo = false;
                        }
                    });
                }

                return operacao;
            })
            .catch((erro) => {
                console.error("Falha ao iniciar reconexão:", erro.message);
            });
    }, TEMPO_RECONEXAO);

    estado.temporizador = temporizador;
    estado.tipoTemporizador = tipo;
}

function tratarFechamento(id, geracao, sock, loggedOut) {
    const estado = obterEstado(id);

    // Um socket antigo não pode limpar nem substituir o estado de uma geração nova.
    if (estado.geracao !== geracao) return;

    if (estado.status === "pairingBlocked") {
        cancelarTemporizador(estado);
        estado.reconexaoAposTentativa = false;
        if (estado.socket === sock) estado.socket = null;
        return;
    }

    if (estado.socket === sock) estado.socket = null;

    if (loggedOut) {
        cancelarTemporizador(estado);
        estado.status = "loggedOut";
        estado.reconexaoAposTentativa = false;
        estado.reinicioAposTentativa = false;
        estado.reinicioManualAtivo = false;

        if(remoteAuth){estado.deslogado=true;return;}
        // 🆕 LIMPEZA AUTOMÁTICA DA SESSÃO CORROMPIDA (Erro 401)
        try {
            const sessionPath = path.join(__dirname, "..", "sessions", id);
            if (fs.existsSync(sessionPath)) {
                fs.rmSync(sessionPath, { recursive: true, force: true });
                console.log(`[SESSÃO] Pasta da sessão ${id} apagada após logout (401).`);
            }
        } catch (e) {
            console.error(`Erro ao limpar a pasta da sessão ${id}:`, e.message);
        }

        // Resetamos deslogado para false. Assim, quando o usuário clicar em 
        // "Gerar Código" no site de novo, o bot vai iniciar do zero.
        estado.deslogado = false; 
        return;
    }

    estado.status = "disconnected";

    if (estado.tentativa) {
        estado.reconexaoAposTentativa = true;
        return;
    }

    agendarConexao(id, "auto");
}

function criarBot(id, opcoes = {}) {
    if(lifecycle.stopping)return Promise.resolve(null);
    try{assertPollSession(id);}catch(error){return Promise.reject(error);}
    const estado = obterEstado(id);

    if (estado.tentativa) return estado.tentativa;
    if (estado.temporizador !== null) return Promise.resolve(estado.socket);
    if (estado.deslogado) return Promise.resolve(null);
    if (estado.socket) return Promise.resolve(estado.socket);

    console.log("Iniciando bot:", id);

    const geracao = ++estado.geracao;
    estado.status = "connecting";
    estado.reconexaoAposTentativa = false;

    let tentativa;

    tentativa = Promise.resolve()
        .then(() => iniciarConexao(id, {
            geracao,
            // 🆕 Repassa as opções de pareamento para o connection.js
            numeroPareamento: altareBoot ? altareBoot.pairingNumber : opcoes.pairingNumber,
            aoReceberCodigo: opcoes.aoReceberCodigo,
            aoFalhar: opcoes.aoFalhar,
            registrarSocket(sock, geracaoCallback = geracao) {
                if (
                    geracaoCallback !== geracao ||
                    estado.geracao !== geracao ||
                    estado.tentativa !== tentativa ||
                    estado.deslogado
                ) {
                    return false;
                }

                estado.socket = sock;
                return true;
            },
            socketAindaAtual(sock, geracaoCallback = geracao) {
                return (
                    estado.geracao === geracaoCallback &&
                    estado.socket === sock
                );
            },
            aoAbrir(sock, geracaoCallback = geracao) {
                if (
                    estado.geracao !== geracaoCallback ||
                    estado.socket !== sock
                ) {
                    return false;
                }

                estado.status = "open";
                estado.reinicioManualAtivo = false;
                return true;
            },
            aoFechar({ socket, geracao: geracaoCallback, loggedOut }) {
                tratarFechamento(id, geracaoCallback, socket, loggedOut);
            }
        }))
        .then((sock) => {
            if (estado.geracao === geracao && estado.socket === sock) {
                console.log("Conexão criada!");
            }

            return sock;
        })
        .catch((erro) => {
            if (estado.geracao === geracao && estado.tentativa === tentativa) {
                const bloqueioPareamento =
                    erro?.pairingConfiguration === true;

                if (estado.socket) {
                    fecharSocket(estado.socket, "falha ao iniciar");
                    estado.socket = null;
                }

                estado.status = bloqueioPareamento
                    ? "pairingBlocked"
                    : "disconnected";
                estado.reinicioManualAtivo = false;
                estado.reconexaoAposTentativa = !bloqueioPareamento;
                console.error("Falha ao iniciar conexão:", erro.message);
            }

            return null;
        })
        .finally(() => {
            if (estado.tentativa !== tentativa) return;

            estado.tentativa = null;

            if (estado.reinicioAposTentativa) {
                estado.reinicioAposTentativa = false;
                estado.reconexaoAposTentativa = false;
                agendarConexao(id, "manual");
                return;
            }

            if (estado.deslogado || estado.geracao !== geracao) return;

            if (estado.reconexaoAposTentativa || estado.status === "disconnected") {
                estado.reconexaoAposTentativa = false;
                agendarConexao(id, "auto");
            }
        });

    estado.tentativa = tentativa;
    return tentativa;
}

function reiniciarBot(id) {
    if(lifecycle.stopping)return Promise.resolve(null);
    try{assertPollSession(id);}catch(error){return Promise.reject(error);}
    console.log("Solicitado restart:", id);

    const estado = obterEstado(id);

    if (estado.reinicioManualAtivo) return Promise.resolve(null);

    cancelarTemporizador(estado);

    const antigo = estado.socket;
    estado.geracao++;
    estado.socket = null;
    estado.deslogado = false;
    estado.status = "restarting";
    estado.reinicioManualAtivo = true;
    estado.reconexaoAposTentativa = false;
    estado.reinicioAposTentativa = Boolean(estado.tentativa);

    if (antigo) {
        fecharSocket(antigo, "reinício manual");
        console.log("Conexão antiga fechada.");
    }

    console.log("Aguardando nova conexão...");

    if (!estado.tentativa) agendarConexao(id, "manual");

    return Promise.resolve(null);
}

// 🆕 NOVO: Lê a pasta de sessões e inicia todos os bots salvos (resolve o problema do restart)
async function carregarSessoesSalvas() {
    const sessionsDir = path.join(__dirname, "..", "sessions");
    
    if (!fs.existsSync(sessionsDir)) {
        console.log("[BOOT] Pasta de sessões não encontrada.");
        return;
    }

    const pastas = fs.readdirSync(sessionsDir, { withFileTypes: true });
    for (const pasta of pastas) {
        if (pasta.isDirectory()) {
            const id = pasta.name;
            console.log(`[BOOT] Iniciando sessão salva: ${id}`);
            criarBot(id).catch(err => console.error(`Falha ao iniciar sessão ${id}:`, err.message));
        }
    }
}

// Remote auth never scans local directories or starts the default session.
if(altareBoot){
    console.log("[ALTARE] Inicialização local restrita a uma sessão.");
    criarBot(altareBoot.id).catch(()=>console.error("[ALTARE] Falha ao iniciar sessão local."));
}else if(remoteAuth){
    console.log("[AUTH] Inicialização remota restrita a uma sessão.");
    criarBot(remoteAuth.id).catch(()=>console.error("[AUTH] Falha ao iniciar sessão remota."));
}else if(restrictedPollSession!==null){
    console.log("[POLL-TEST] Boot restrito a uma sessão previamente registrada.");
    criarBot(restrictedPollSession).catch(erro=>{
        console.error("[POLL-TEST] Falha ao iniciar sessão experimental.");
    });
}else{
    // Original normal startup.
    carregarSessoesSalvas().catch(erro => {
        console.error("Falha ao carregar sessões salvas:", erro.message);
    });
    if(config.sessionName){
        criarBot(config.sessionName).catch(erro=>{
            console.error("Falha ao iniciar bot principal:",erro.message);
        });
    }
}

// 🤖 NOVO: Inicia a checagem de atualização do yt-dlp em background (não trava o bot)
setTimeout(() => {
    atualizarYtdlp().catch(err => console.log("[YT-DLP BG ERRO]", err.message));
}, 5000);

module.exports = {
    bots,
    criarBot,
    reiniciarBot,
    remoteReady(){return Boolean(remoteAuth&&obterEstado(remoteAuth.id).status==="open"&&obterEstado(remoteAuth.id).socket);}
};