"use strict";
const {executeGraphics}=require("../../utils/localGraphics");
module.exports={name:["paleta"],description:"Gera uma paleta de cores HEX e RGB sem API",execute:ctx=>executeGraphics("palette",ctx)};
