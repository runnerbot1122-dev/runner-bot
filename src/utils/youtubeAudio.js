const fs = require("node:fs/promises");
const fsSync = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
const MAX_QUERY_LENGTH = 200;
const MAX_RESULTS = 2; // Busca menor: reduz metadados sem alterar o download nem o limite de memória.
const MAX_CANDIDATES_TO_CHECK = 2;
const MAX_DURATION_SECONDS = 6 * 60;
const MAX_AUDIO_BYTES = 12 * 1024 * 1024;
const MAX_DECLARED_DOWNLOAD_BYTES = 20 * 1024 * 1024;
const DIAGNOSTIC_SAMPLE_INTERVAL_MS = 1000;
const MAX_DIAGNOSTIC_PROCESS_DEPTH = 4;
const MAX_DIAGNOSTIC_PROCESS_COUNT = 24;
const YOUTUBE_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const THUMBNAIL_HOSTS = new Set(["i.ytimg.com", "img.youtube.com"]);

function obterIdVideoYoutube(value) {
    try {
        const url = new URL(value);
        if (url.protocol !== "https:" || url.username || url.password || url.port) {
            return null;
        }

        const host = url.hostname.toLowerCase();
        let id = null;
        if (["youtube.com", "www.youtube.com", "m.youtube.com"].includes(host)) {
            id = url.pathname === "/watch" ? url.searchParams.get("v") : null;
        } else if (host === "youtu.be") {
            id = url.pathname.slice(1).split("/", 1)[0];
        }

        return id && YOUTUBE_ID_PATTERN.test(id) ? id : null;
    } catch {
        return null;
    }
}

function executarArquivoObservavel(executavel, args, options, observador = {}) {
    let childProceso;
    const promise = new Promise((resolve, reject) => {
        let eventosPendentes = Promise.resolve();
        let erroExecucao;
        let stdoutFinal = "";
        let stderrFinal = "";

        const child = execFile(executavel, args, options, (error, stdout, stderr) => {
            erroExecucao = error;
            stdoutFinal = stdout;
            stderrFinal = stderr;
            if (erroExecucao) {
                if (erroExecucao.stdout === undefined) erroExecucao.stdout = stdout;
                if (erroExecucao.stderr === undefined) erroExecucao.stderr = stderr;
            }
            void eventosPendentes.then(() => {
                if (erroExecucao) reject(erroExecucao);
                else resolve({ stdout: stdoutFinal, stderr: stderrFinal });
            }, reject);
        });
        childProceso = child;

        const enfileirarEvento = callback => valor => {
            if (typeof callback !== "function") return;
            eventosPendentes = eventosPendentes
                .then(() => callback(valor))
                .catch(() => {});
        };
        const onSpawn = enfileirarEvento(observador.onSpawn);
        child.once("spawn", () => {
            onSpawn(child.pid);
        });
        child.once("exit", (code, signal) => {
            if (typeof observador.onExit !== "function") return;
            eventosPendentes = eventosPendentes
                .then(() => observador.onExit(code, signal, child.pid))
                .catch(() => {});
        });
    });
    promise.child = childProceso;
    return promise;
}

function criarErro(code, message) {
    const error = new Error(message);
    error.code = code;
    return error;
}

function textoSeguro(value, maxLength) {
    return String(value || "")
        .replace(/[\u0000-\u001f\u007f]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, maxLength)
        .trim();
}

function nomeArquivoSeguro(title) {
    const base = textoSeguro(title, 90)
        .normalize("NFKC")
        .replace(/[<>:"/\\|?*]/g, "_")
        .replace(/[. ]+$/g, "")
        .trim();

    return `${base || "runner-play"}.mp3`;
}

function normalizarBusca(value) {
    return String(value || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9 ]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function obterThumbnail(thumbnail, id) {
    const fallback = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

    if (typeof thumbnail !== "string" || !thumbnail.trim()) {
        return fallback;
    }

    try {
        const url = new URL(thumbnail);
        const pathParts = url.pathname.split("/").filter(Boolean);
        const segura = url.protocol === "https:" &&
            THUMBNAIL_HOSTS.has(url.hostname.toLowerCase()) &&
            !url.username &&
            !url.password &&
            !url.port &&
            pathParts.includes(id);

        return segura ? url.toString() : fallback;
    } catch {
        return fallback;
    }
}

function pareceMp3(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length < 4) {
        return false;
    }

    if (buffer.subarray(0, 3).toString("ascii") === "ID3") {
        return true;
    }

    const limite = Math.min(buffer.length - 1, 4096);
    for (let index = 0; index < limite; index++) {
        if (buffer[index] === 0xff && (buffer[index + 1] & 0xe0) === 0xe0) {
            return true;
        }
    }

    return false;
}

function parseJson(stdout, etapa) {
    try {
        return JSON.parse(String(stdout || "").trim());
    } catch {
        throw criarErro("YT_DLP_BAD_JSON", `yt-dlp retornou metadados inválidos na etapa ${etapa}`);
    }
}

function obterBinarioEmbutido(platform = process.platform, arch = process.arch) {
    if (platform !== "linux") return null;

    const diretorios = {
        x64: "linux-x64",
        arm64: "linux-arm64"
    };
    const diretorio = diretorios[arch];
    if (!diretorio) return null;

    const candidato = path.resolve(
        __dirname,
        "../../vendor/yt-dlp",
        diretorio,
        "yt-dlp"
    );

    try {
        return fsSync.statSync(candidato).isFile() ? candidato : null;
    } catch {
        return null;
    }
}

function formatarMiB(bytes) {
    const numero = Number(bytes);
    return Number.isFinite(numero) && numero >= 0
        ? `${(numero / (1024 * 1024)).toFixed(1)}MB`
        : "na";
}

function resumirStderr(value) {
    return String(value || "")
        .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, "")
        .replace(/https?:\/\/[^\s"'<>]+/gi, value => {
            try {
                const url = new URL(value);
                url.username = "";
                url.password = "";
                url.search = url.search ? "?[parâmetros ocultos]" : "";
                url.hash = "";
                return url.toString();
            } catch {
                return "[URL omitida]";
            }
        })
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 1200);
}

async function lerTextoDiagnostico(fileSystem, caminho) {
    try {
        return String(await fileSystem.readFile(caminho, "utf8")).trim();
    } catch {
        return null;
    }
}

async function lerExecutavelDiagnostico(fileSystem, caminho) {
    try {
        return path.basename(String(await fileSystem.readlink(caminho))).replace(/ \(deleted\)$/, "");
    } catch {
        return null;
    }
}

function parsearCamposChaveValor(texto) {
    return Object.fromEntries(
        String(texto || "")
            .split(/\r?\n/)
            .map(linha => linha.trim().split(/\s+/, 2))
            .filter(partes => partes.length === 2)
    );
}

function formatarBytesCgroup(valor) {
    if (valor === null) return "na";
    if (valor === "max") return "max";
    if (!/^\d+$/.test(valor)) return "inv";
    return formatarMiB(valor);
}

function formatarContadoresCgroup(texto, chaves) {
    if (texto === null) return "na";
    const valores = parsearCamposChaveValor(texto);
    if (!chaves.some(chave => Object.hasOwn(valores, chave))) return "inv";
    return chaves
        .map(chave => {
            const valor = valores[chave];
            const seguro = valor === undefined ? "na" : /^\d+$/.test(valor) ? valor : "inv";
            return `${chave}=${seguro}`;
        })
        .join(",");
}

const CONTADORES_CGROUP_V2 = ["low", "high", "max", "oom", "oom_kill", "oom_group_kill"];

async function obterMetricasCgroup(fileSystem) {
    const [v2Atual, v2Pico, v2Limite, v2Eventos, v2EventosLocal] = await Promise.all([
        lerTextoDiagnostico(fileSystem, "/sys/fs/cgroup/memory.current"),
        lerTextoDiagnostico(fileSystem, "/sys/fs/cgroup/memory.peak"),
        lerTextoDiagnostico(fileSystem, "/sys/fs/cgroup/memory.max"),
        lerTextoDiagnostico(fileSystem, "/sys/fs/cgroup/memory.events"),
        lerTextoDiagnostico(fileSystem, "/sys/fs/cgroup/memory.events.local")
    ]);

    if (v2Atual !== null) {
        return {
            versao: "v2",
            atual: formatarBytesCgroup(v2Atual),
            pico: formatarBytesCgroup(v2Pico),
            limite: formatarBytesCgroup(v2Limite),
            eventos: formatarContadoresCgroup(v2Eventos, CONTADORES_CGROUP_V2),
            eventosLocal: formatarContadoresCgroup(v2EventosLocal, CONTADORES_CGROUP_V2),
            underOom: "na",
            oomKill: "na",
            failcnt: "na"
        };
    }

    const [v1Atual, v1Pico, v1Limite, v1Falhas, v1OomControl] = await Promise.all([
        lerTextoDiagnostico(fileSystem, "/sys/fs/cgroup/memory/memory.usage_in_bytes"),
        lerTextoDiagnostico(fileSystem, "/sys/fs/cgroup/memory/memory.max_usage_in_bytes"),
        lerTextoDiagnostico(fileSystem, "/sys/fs/cgroup/memory/memory.limit_in_bytes"),
        lerTextoDiagnostico(fileSystem, "/sys/fs/cgroup/memory/memory.failcnt"),
        lerTextoDiagnostico(fileSystem, "/sys/fs/cgroup/memory/memory.oom_control")
    ]);

    if (v1Atual !== null) {
        return {
            versao: "v1",
            atual: formatarBytesCgroup(v1Atual),
            pico: formatarBytesCgroup(v1Pico),
            limite: formatarBytesCgroup(v1Limite),
            eventos: "na",
            eventosLocal: "na",
            underOom: formatarContadoresCgroup(v1OomControl, ["under_oom"]),
            // memory.oom_control.oom_kill is not used as a historical counter.
            oomKill: "na",
            failcnt: v1Falhas === null
                ? "na"
                : /^\d+$/.test(v1Falhas) ? v1Falhas : "inv"
        };
    }

    return {
        versao: "indisponivel",
        atual: "na",
        pico: "na",
        limite: "na",
        eventos: "na",
        eventosLocal: "na",
        underOom: "na",
        oomKill: "na",
        failcnt: "na"
    };
}

async function obterArvoreProcessos(pidRaiz, fileSystem) {
    const processos = [];
    const visitados = new Set();

    async function visitar(pid, profundidade) {
        if (
            processos.length >= MAX_DIAGNOSTIC_PROCESS_COUNT ||
            profundidade > MAX_DIAGNOSTIC_PROCESS_DEPTH ||
            !/^\d+$/.test(String(pid)) ||
            visitados.has(String(pid))
        ) {
            return;
        }

        visitados.add(String(pid));
        const [status, comm, executavel] = await Promise.all([
            lerTextoDiagnostico(fileSystem, `/proc/${pid}/status`),
            lerTextoDiagnostico(fileSystem, `/proc/${pid}/comm`),
            lerExecutavelDiagnostico(fileSystem, `/proc/${pid}/exe`)
        ]);
        if (status === null) return;

        const campo = nome => status.match(new RegExp(`^${nome}:\\s*(.+)$`, "m"))?.[1] || "";
        const nomesLocais = [comm, campo("Name"), executavel]
            .filter(Boolean)
            .map(nome => path.basename(nome).toLowerCase());
        const tipo = nomesLocais.some(nome => /^ffmpeg(?:$|[-_.])/.test(nome))
            ? "ffmpeg"
            : nomesLocais.some(nome => /^yt-dlp(?:$|[-_.])/.test(nome))
                ? "yt-dlp"
                : nomesLocais.some(nome => /^node(?:$|[-_.])/.test(nome))
                    ? "node"
                    : "outro";
        const processo = {
            tipo,
            rssKb: Number(campo("VmRSS").match(/\d+/)?.[0]) || 0,
            hwmKb: Number(campo("VmHWM").match(/\d+/)?.[0]) || 0
        };
        processos.push(processo);

        const filhos = await lerTextoDiagnostico(
            fileSystem,
            `/proc/${pid}/task/${pid}/children`
        );
        if (filhos === null) return;

        for (const filho of filhos.split(/\s+/).filter(Boolean)) {
            await visitar(filho, profundidade + 1);
        }
    }

    await visitar(pidRaiz, 0);
    return {
        disponivel: processos.length > 0,
        processos,
        ffmpegVisto: processos.some(processo => processo.tipo === "ffmpeg")
    };
}

function criarServicoYtDlp({
    executar = executarArquivoObservavel,
    env = process.env,
    fileSystem = fs,
    tempDir = os.tmpdir(),
    maxConcurrent = 1,
    logger = console
} = {}) {
    let downloadsAtivos = 0;
    let binarioEmbutidoPreparado = false;

    function obterExecutavel() {
        return env.YT_DLP_PATH?.trim() ||
            env.YTDLP_PATH?.trim() ||
            obterBinarioEmbutido() ||
            "yt-dlp";
    }

    function argumentosRuntime() {
        // Não iniciar um segundo processo Node automaticamente: em containers
        // com limite de memória baixo, o runtime EJS pode elevar o pico de RSS.
        // Ative-o explicitamente via YT_DLP_JS_RUNTIME quando necessário.
        const runtime = env.YT_DLP_JS_RUNTIME?.trim() || "";
        if (!runtime) return [];

        if (!/^(deno|node|quickjs)(:[^\u0000\r\n]+)?$/.test(runtime)) {
            throw criarErro(
                "YT_DLP_INVALID_RUNTIME",
                "YT_DLP_JS_RUNTIME deve ser deno, node, quickjs ou incluir o caminho do executável"
            );
        }

        return ["--js-runtimes", runtime];
    }

    function opcoes(timeout, maxBuffer) {
        return {
            timeout,
            maxBuffer,
            windowsHide: true,
            encoding: "utf8"
        };
    }

    function registrarEtapa(etapa, estado, complemento = "") {
        const rssMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
        const metodo = estado === "erro"
            ? logger?.error
            : logger?.info || logger?.log;
        if (typeof metodo !== "function") return;
        metodo.call(
            logger,
            `[YT-DLP] etapa=${etapa} estado=${estado} rss=${rssMb}MB${complemento ? ` ${complemento}` : ""}`
        );
    }

    async function executarYtDlp(args, timeout, maxBuffer, etapa) {
        const executavel = obterExecutavel();
        const binarioEmbutido = obterBinarioEmbutido();
        const inicio = Date.now();
        let pidFilho = null;
        let timerAmostragem = null;
        let amostraAtiva = false;

        async function registrarSnapshot(motivo) {
            if (amostraAtiva) return;
            amostraAtiva = true;
            try {
                const [cgroup, arvore] = await Promise.all([
                    obterMetricasCgroup(fileSystem),
                    pidFilho ? obterArvoreProcessos(pidFilho, fileSystem) : Promise.resolve(null)
                ]);
                const nodeRss = formatarMiB(process.memoryUsage().rss);
                const listaProcessos = arvore?.disponivel
                    ? arvore.processos.map(processo =>
                        `${processo.tipo}(rss=${processo.rssKb}KB,hwm=${processo.hwmKb}KB)`
                    ).join(",")
                    : "na";
                const ffmpeg = arvore?.disponivel
                    ? (arvore.ffmpegVisto ? "sim" : "nao")
                    : "indisponivel";
                const cgroupTexto = `cgroup=${cgroup.versao},mem=${cgroup.atual},peak=${cgroup.pico},limit=${cgroup.limite},v2_events={${cgroup.eventos}},v2_events_local={${cgroup.eventosLocal}},v1_under_oom={${cgroup.underOom}},v1_oom_kill={${cgroup.oomKill}},v1_failcnt=${cgroup.failcnt}`;
                const texto = `[YT-DLP] etapa=${etapa} diagnóstico=${motivo} pid=${pidFilho ?? "na"} node_rss=${nodeRss} ${cgroupTexto} ffmpeg_observado=${ffmpeg} processos=${listaProcessos}`;
                const metodo = logger?.info || logger?.log;
                if (typeof metodo === "function") metodo.call(logger, texto);
            } catch {
                // Diagnóstico é best-effort e nunca deve interromper o subprocesso.
            } finally {
                amostraAtiva = false;
            }
        }

        registrarEtapa(etapa, "início");

        try {
            if (
                binarioEmbutido &&
                executavel === binarioEmbutido &&
                !binarioEmbutidoPreparado
            ) {
                const modo = fsSync.statSync(executavel).mode;
                if ((modo & 0o111) === 0) {
                    await fs.chmod(executavel, 0o755);
                }
                binarioEmbutidoPreparado = true;
            }

            await registrarSnapshot("antes-spawn");
            const resultado = await executar(
                executavel,
                args,
                opcoes(timeout, maxBuffer),
                {
                    onSpawn: async pid => {
                        pidFilho = pid;
                        await registrarSnapshot("spawn");
                        timerAmostragem = setInterval(() => {
                            void registrarSnapshot("amostra");
                        }, DIAGNOSTIC_SAMPLE_INTERVAL_MS);
                        timerAmostragem.unref?.();
                    },
                    onExit: async (code, signal, pid) => {
                        if (timerAmostragem) clearInterval(timerAmostragem);
                        await registrarSnapshot("exit");
                        const metodo = logger?.info || logger?.log;
                        if (typeof metodo === "function") {
                            metodo.call(
                                logger,
                                `[YT-DLP] etapa=${etapa} processo=exit pid=${pid ?? "na"} code=${code ?? "na"} signal=${signal ?? "none"} tempo=${Date.now() - inicio}ms`
                            );
                        }
                    }
                }
            );
            registrarEtapa(etapa, "concluída", `tempo=${Date.now() - inicio}ms`);
            return resultado;
        } catch (error) {
            if (timerAmostragem) clearInterval(timerAmostragem);
            const stderr = resumirStderr(error?.stderr);
            const stdout = stderr ? "" : resumirStderr(error?.stdout);
            const diagnostico = stderr
                ? ` stderr=${JSON.stringify(stderr)}`
                : stdout
                    ? ` stdout=${JSON.stringify(stdout)}`
                    : "";
            registrarEtapa(
                etapa,
                "erro",
                `code=${String(error?.code ?? "-")} signal=${String(error?.signal ?? "-")} killed=${Boolean(error?.killed)}${diagnostico}`
            );
            throw error;
        }
    }

    async function buscarEBaixarAudio(query) {
        const busca = String(query || "").trim();
        if (!busca) return null;
        if (busca.length > MAX_QUERY_LENGTH) {
            throw criarErro(
                "PLAY_QUERY_TOO_LONG",
                `A pesquisa deve ter no máximo ${MAX_QUERY_LENGTH} caracteres`
            );
        }
        if (downloadsAtivos >= maxConcurrent) {
            throw criarErro("PLAY_BUSY", "Limite de downloads simultâneos atingido");
        }

        downloadsAtivos++;
        let diretorioTemporario;

        try {
            const runtime = argumentosRuntime();
            const videoIdDireto = obterIdVideoYoutube(busca);
            const urlDireta = videoIdDireto
                ? `https://www.youtube.com/watch?v=${videoIdDireto}`
                : null;
            const argumentosBase = [
                "--ignore-config",
                "--no-plugin-dirs",
                "--no-warnings",
                "--no-progress",
                "--quiet"
            ];

            const argumentosBusca = urlDireta
                ? [
                    ...argumentosBase,
                    "--no-playlist",
                    "--dump-single-json",
                    "--skip-download",
                    ...runtime,
                    urlDireta
                ]
                : [
                    ...argumentosBase,
                    "--flat-playlist",
                    "--playlist-end",
                    String(MAX_RESULTS),
                    "--dump-single-json",
                    "--skip-download",
                    ...runtime,
                    `ytsearch${MAX_RESULTS}:${busca}`
                ];
            const resultadoBusca = await executarYtDlp(
                argumentosBusca,
                30000,
                5 * 1024 * 1024,
                "busca"
            );

            const dadosBusca = parseJson(resultadoBusca.stdout, "busca");
            const termos = urlDireta
                ? []
                : normalizarBusca(busca).split(" ").filter(Boolean);
            const entradas = Array.isArray(dadosBusca?.entries)
                ? dadosBusca.entries
                : [dadosBusca];

            const candidatos = entradas
                .map((item, index) => {
                    const id = String(item?.id || "");
                    if (!YOUTUBE_ID_PATTERN.test(id)) return null;

                    const duracao = Number(item?.duration);
                    const aoVivo = item?.is_live === true ||
                        item?.live_status === "is_live" ||
                        item?.live_status === "is_upcoming";
                    if (
                        !Number.isFinite(duracao) ||
                        duracao <= 0 ||
                        duracao > MAX_DURATION_SECONDS ||
                        aoVivo
                    ) {
                        return null;
                    }

                    const tituloNormalizado = normalizarBusca(item?.title);
                    const correspondencias = termos.filter(termo =>
                        tituloNormalizado.includes(termo)
                    ).length;

                    return { id, index, correspondencias, duracao, item };
                })
                .filter(Boolean)
                .sort((a, b) =>
                    b.correspondencias - a.correspondencias || a.index - b.index
                )
                .slice(0, MAX_CANDIDATES_TO_CHECK);

            registrarEtapa("metadados", "local", `candidatos=${candidatos.length}`);
            const candidato = candidatos[0];
            if (!candidato) return null;

            const detalhe = candidato.item;
            const faixa = {
                id: candidato.id,
                url: `https://www.youtube.com/watch?v=${candidato.id}`,
                titulo: textoSeguro(detalhe.title, 120) || busca,
                artista: textoSeguro(
                    detalhe.artist || detalhe.creator || detalhe.uploader || detalhe.channel,
                    80
                ) || "Artista não informado",
                duracaoSegundos: candidato.duracao,
                thumbnail: obterThumbnail(detalhe.thumbnail, candidato.id)
            };

            diretorioTemporario = await fileSystem.mkdtemp(
                path.join(tempDir, "runner-play-")
            );
            const outputTemplate = path.join(diretorioTemporario, "audio.%(ext)s");

            await executarYtDlp([
                ...argumentosBase,
                "--no-playlist",
                "--format",
                "bestaudio/best",
                "--extract-audio",
                "--audio-format",
                "mp3",
                "--audio-quality",
                "5",
                "--match-filters",
                `duration <= ${MAX_DURATION_SECONDS}`,
                "--max-filesize",
                `${Math.ceil(MAX_DECLARED_DOWNLOAD_BYTES / (1024 * 1024))}M`,
                "--output",
                outputTemplate,
                ...runtime,
                faixa.url
            ], 120000, 4 * 1024 * 1024, "download");

            const caminhoAudio = path.join(diretorioTemporario, "audio.mp3");
            let infoArquivo;
            try {
                infoArquivo = await fileSystem.stat(caminhoAudio);
            } catch {
                throw criarErro("PLAY_MP3_MISSING", "yt-dlp não gerou o arquivo MP3 esperado");
            }

            if (infoArquivo.size > MAX_AUDIO_BYTES) {
                throw criarErro("PLAY_MP3_TOO_LARGE", "O MP3 excede o limite de envio");
            }
            if (infoArquivo.size < 4) {
                throw criarErro("PLAY_MP3_INVALID", "O MP3 gerado está vazio ou incompleto");
            }

            const audio = await fileSystem.readFile(caminhoAudio);
            if (!pareceMp3(audio)) {
                throw criarErro("PLAY_MP3_INVALID", "O arquivo gerado não parece ser MP3 válido");
            }

            return {
                id: faixa.id,
                title: faixa.titulo,
                artist: faixa.artista,
                thumbnailUrl: faixa.thumbnail,
                audioBuffer: audio,
                fileName: nomeArquivoSeguro(faixa.titulo),
                durationSeconds: faixa.duracaoSegundos
            };
        } finally {
            try {
                if (diretorioTemporario) {
                    await fileSystem.rm(diretorioTemporario, {
                        recursive: true,
                        force: true
                    });
                }
            } finally {
                downloadsAtivos--;
            }
        }
    }

    return { buscarEBaixarAudio };
}

const servicoPadrao = criarServicoYtDlp();

module.exports = {
    buscarEBaixarAudio: servicoPadrao.buscarEBaixarAudio,
    criarServicoYtDlp,
    executarArquivoObservavel,
    getBundledYtDlpPath: obterBinarioEmbutido,
    constants: {
        MAX_QUERY_LENGTH,
        MAX_RESULTS,
        MAX_DURATION_SECONDS,
        MAX_AUDIO_BYTES
    }
};
