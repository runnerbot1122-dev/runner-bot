"use strict";
const {flow}=require("../../utils/runnerMediaFlow");
const sendNYXMedia=require("../../utils/sendNYXMedia");
module.exports={name:["play_opcao_interno"],description:"Entrega o áudio do YouTube selecionado no menu interativo",execute:ctx=>flow.choose(ctx,sendNYXMedia)};
