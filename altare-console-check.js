'use strict';
console.log('[CONSOLE] WhatsApp DESATIVADO');
console.log('[CONSOLE] stdin TTY: '+Boolean(process.stdin.isTTY));
console.log('[CONSOLE] stdout TTY: '+Boolean(process.stdout.isTTY));
console.log('[CONSOLE] Digite TESTE no console da Altare e pressione Enter.');
const rl=require('node:readline').createInterface({input:process.stdin,output:process.stdout,terminal:false});
rl.on('line',line=>{
 if(line.trim()==='TESTE')console.log('[CONSOLE] ALTARE_INPUT_OK');
 else console.log('[CONSOLE] Entrada ignorada.');
});
rl.on('close',()=>console.log('[CONSOLE] Entrada encerrada.'));
setInterval(()=>{},60000);
