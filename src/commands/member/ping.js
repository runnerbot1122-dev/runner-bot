"use strict";
const {runPing}=require("../../utils/pingDelivery");
module.exports={
 name:"ping",
 description:"Mede o tempo de submissão de uma resposta do bot",
 execute:async ctx=>{await runPing(ctx);}
};
