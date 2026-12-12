require("dotenv").config();
const {vaultMode}=require("./src/core/vaultAuthRuntime");

async function boot(){
    const remote=vaultMode();
    if(remote){
        const {prepareSettingsStoragePath}=require("./src/core/settingsStoragePath");
        const {openSettingsVault}=require("./src/core/settingsVaultRuntime");
        await openSettingsVault({
            namespace:"settings:"+remote.id,
            storageDir:prepareSettingsStoragePath(),
            onFatal:()=>{
                console.error("[SETTINGS] Falha na persistência; encerrando processo.");
                process.exit(1);
            }
        });
        console.log("[SETTINGS] Configurações restauradas.");
    }
    require("./pairing-server");
    require("./src/core/manager");
}
boot().catch(()=>{
    console.error("[BOOT] Inicialização interrompida por falha de configuração ou armazenamento.");
    process.exit(1);
});
