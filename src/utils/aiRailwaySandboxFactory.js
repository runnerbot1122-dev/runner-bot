"use strict";
// Explicit project-token authentication. No bot credentials are forwarded to the VM.
const {createSandboxWorker}=require("./aiSandboxWorker");
function createRailwaySandboxFactory({Sandbox,token,environmentId,checkpoint}={}){
    if(typeof Sandbox?.create!=="function"||typeof token!=="string"||!token.trim()||token.length>4096||typeof environmentId!=="string"||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(environmentId)||typeof checkpoint!=="string"||!/^[a-z0-9][a-z0-9-]{0,63}$/.test(checkpoint))throw Error("invalid_worker_configuration");
    return async function createSandbox(options){
        if(options?.networkIsolation!=="ISOLATED"||options.idleTimeoutMinutes!==5||options.resources?.cpu!==2||options.resources?.memoryGB!==1)throw Error("invalid_worker_configuration");
        // Never merge arbitrary request options into provisioning credentials or environment.
        return Sandbox.create(checkpoint,{token,authType:"project-token",environmentId,networkIsolation:"ISOLATED",idleTimeoutMinutes:5,resources:{cpu:2,memoryGB:1}});
    };
}
function createRailwayWorker({Sandbox,token,environmentId,checkpoint,root}={}){
    return createSandboxWorker({createSandbox:createRailwaySandboxFactory({Sandbox,token,environmentId,checkpoint}),root});
}
module.exports={createRailwaySandboxFactory,createRailwayWorker};
