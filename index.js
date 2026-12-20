require("dotenv").config();
const {vaultMode}=require("./src/core/vaultAuthRuntime");
const {settingsMode}=require("./src/core/settingsStoragePath");

async function boot(){
    const remote=vaultMode();
    const settings=settingsMode();
    if(settings){
        const {prepareSettingsStoragePath}=require("./src/core/settingsStoragePath");
        const {openSettingsVault}=require("./src/core/settingsVaultRuntime");
        await openSettingsVault({
            namespace:settings.namespace,
            storageDir:prepareSettingsStoragePath(),
            onFatal:()=>{
                console.error("[SETTINGS] Falha na persistência; encerrando processo.");
                process.exit(1);
            }
        });
        console.log("[SETTINGS] Configurações restauradas.");
    }
    // A host with persistent local auth and remote settings uses the existing console only.
    // Never start the public pairing API in this configuration.
    if(!settings||remote)require("./pairing-server");
    require("./src/core/manager");
    if(settings&&!remote){
        const {createHostHealthServer,readPort}=require("./scripts/render-entrypoint");
        const {estados}=require("./src/core/restartState");
        const {sessionName}=require("./src/config/config");
        const health=createHostHealthServer({mode:"live",isReady:()=>{
            const state=estados.get(sessionName);
            return state?.status==="open"&&Boolean(state.socket);
        }});
        health.on("error",()=>{
            console.error("[HEALTH] Falha ao iniciar monitoramento.");
            process.exit(1);
        });
        health.listen(readPort(),"0.0.0.0",()=>console.log("[HEALTH] Monitoramento ativo."));
    }
}
boot().catch(()=>{
    console.error("[BOOT] Inicialização interrompida por falha de configuração ou armazenamento.");
    process.exit(1);
});
