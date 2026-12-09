"use strict";
// Only presence for the conversation already being answered. No artificial reply delay.
const sessions=new WeakMap();
const CHAT=/^[0-9-]+@(g\.us|s\.whatsapp\.net|lid)$/;
function startTyping(ctx,{refreshMs=8000,maxMs=60000}={}){
    const sock=ctx?.sock,chat=ctx?.chat;
    if(!sock||typeof sock.sendPresenceUpdate!=="function"||typeof chat!=="string"||!CHAT.test(chat))return ()=>{};
    let map=sessions.get(sock);
    if(!map){map=new Map();sessions.set(sock,map);}
    let state=map.get(chat);
    if(!state){
        if(map.size>=64)return ()=>{};
        state={count:0,closed:false,inFlight:false};
        map.set(chat,state);
        const send=type=>Promise.resolve().then(()=>sock.sendPresenceUpdate(type,chat)).catch(()=>{});
        const tick=()=>{
            if(state.closed||state.inFlight)return;
            state.inFlight=true;
            send("composing").finally(()=>{
                state.inFlight=false;
                // If the old composing request completed after stop, clear it again,
                // unless a new answer has already started in this chat.
                if(state.closed&&!map.has(chat))void send("paused");
            });
        };
        state.close=()=>{
            if(state.closed)return;
            state.closed=true;clearInterval(state.interval);clearTimeout(state.deadline);
            if(map.get(chat)===state){map.delete(chat);void send("paused");}
        };
        tick();
        state.interval=setInterval(tick,refreshMs);
        state.deadline=setTimeout(state.close,maxMs);
        state.interval.unref?.();state.deadline.unref?.();
    }
    state.count++;
    let stopped=false;
    return ()=>{
        if(stopped)return;
        stopped=true;
        if(--state.count===0)state.close();
    };
}
async function withTyping(ctx,work){
    const stop=startTyping(ctx);
    try{return await work();}
    finally{stop();}
}
module.exports={startTyping,withTyping};
