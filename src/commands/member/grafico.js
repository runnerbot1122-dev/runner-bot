"use strict";
const {executeGraphics}=require("../../utils/localGraphics");
module.exports={name:["grafico"],description:"Gera gráfico de barras local a partir de valores",execute:ctx=>executeGraphics("chart",ctx)};
