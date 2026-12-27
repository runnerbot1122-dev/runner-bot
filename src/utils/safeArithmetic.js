"use strict";
// Bounded arithmetic grammar. No JavaScript execution, external resources or variables.
function parse(input,syntaxOnly=false){
 if(typeof input!=="string"||!input.trim()||input.length>240||!/^[0-9.,+\-*/×÷()\s]+$/.test(input)||/[\r\n]/.test(input))throw Error("invalid_expression");
 const s=input.replace(/,/g,".").replace(/×/g,"*").replace(/÷/g,"/");
 let i=0,depth=0;
 const spaces=()=>{while(i<s.length&&/\s/.test(s[i]))i++;};
 const take=op=>{spaces();if(s[i]!==op)return false;i++;return true;};
 const finite=n=>{if(syntaxOnly)return 1;if(!Number.isFinite(n)||Math.abs(n)>1e100)throw Error("invalid_result");return n;};
 function factor(){
  spaces();
  if(++depth>24)throw Error("expression_depth");
  try{
   if(take("+"))return factor();
   if(take("-"))return finite(-factor());
   if(take("(")){const n=expression();if(!take(")"))throw Error("invalid_expression");return n;}
   const match=/^(?:\d+(?:\.\d*)?|\.\d+)/.exec(s.slice(i));
   if(!match||match[0].length>100)throw Error("invalid_expression");
   i+=match[0].length;return finite(Number(match[0]));
  }finally{depth--;}
 }
 function product(){
  let n=factor();
  while(true){if(take("*"))n=finite(n*factor());else if(take("/")){const d=factor();if(!syntaxOnly&&d===0)throw Error("division_by_zero");n=finite(n/d);}else return n;}
 }
 function expression(){
  let n=product();
  while(true){if(take("+"))n=finite(n+product());else if(take("-"))n=finite(n-product());else return n;}
 }
 const n=expression();spaces();
 if(i!==s.length)throw Error("invalid_expression");
 return Object.is(n,-0)?0:n;
}
function calculate(input){return parse(input);}
function validateSyntax(input){parse(input,true);return true;}
module.exports={calculate,validateSyntax};
