"use strict";
// The hosted console may not provide a TTY. Only explicit, local single-session
// Altare boot opts into a configured phone number; never opens a public pairing API.
function altareBootOptions(env=process.env,id){
    if(env.RUNNER_HOST!=="altare")return null;
    if(env.RUNNER_AUTH_STORE!=="local"||env.RUNNER_SETTINGS_STORE!=="supabase")
        throw Error("ALTARE_STORAGE_MODE_INVALID");
    if(typeof id!=="string"||!/^[A-Za-z0-9_-]{1,128}$/.test(id))
        throw Error("ALTARE_SESSION_INVALID");
    const flag=env.RUNNER_ALTARE_PAIRING||"false";
    if(flag!=="true"&&flag!=="false")throw Error("ALTARE_PAIRING_FLAG_INVALID");
    if(flag==="false")return {id,pairingNumber:undefined};
    const number=String(env.PAIRING_PHONE_NUMBER||"").trim();
    if(!/^[1-9][0-9]{7,14}$/.test(number))throw Error("ALTARE_PAIRING_NUMBER_INVALID");
    return {id,pairingNumber:number};
}
module.exports={altareBootOptions};
