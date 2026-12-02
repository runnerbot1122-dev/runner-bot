"use strict";
const {flow}=require("../../utils/runnerMediaFlow");
const sendNYXMedia=require("../../utils/sendNYXMedia");
module.exports={name:["play_opcao_interno"],description:"Entrega opções autorizadas do Runner Media Engine",execute:ctx=>flow.choose(ctx,sendNYXMedia)};
