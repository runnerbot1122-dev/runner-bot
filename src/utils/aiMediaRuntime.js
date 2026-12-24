"use strict";
// Multimodal requests are independent of developer tools. Preserve legacy
// orchestrator opt-in while allowing a dedicated read-only media feature flag.
function mediaEnabled(env=process.env){
    return env.BOT_AI_MULTIMODAL==="true"||env.BOT_DEV_ORCHESTRATOR==="true";
}
module.exports={mediaEnabled};
