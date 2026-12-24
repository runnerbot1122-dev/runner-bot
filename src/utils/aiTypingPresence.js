"use strict";
// Presence is scoped to the conversation being answered; no artificial delay.
const sessions=new WeakMap();
const CHAT=/^[0-9-]+@(g\.us|s\.whatsapp\.net|lid)$/;
function startTyping(ctx,{refreshMs=8000,maxMs=60000,type="composing"}={}){
    if(!["composing","recording"].includes(type))throw Error("Invalid chat presence");
    const sock=ctx?.sock,chat=ctx?.chat;
    if(!sock||typeof sock.sendPresenceUpdate!=="function"||typeof chat!=="string"||!CHAT.test(chat))return ()=>{};
    let map=sessions.get(sock);
    if(!map){map=new Map();sessions.set(sock,map);}
    let state=map.get(chat);
    if(!state){
        if(map.size>=64)return ()=>{};
        state={count:0,recording:0,closed:false,inFlight:false};
        map.set(chat,state);
        const send=type=>Promise.resolve().then(()=>sock.sendPresenceUpdate(type,chat)).catch(()=>{});
        state.current=()=>state.recording>0?"recording":"composing";
        state.tick=()=>{
            if(state.closed||state.inFlight||!state.count)return;
            const sent=state.current();
            state.inFlight=true;
            send(sent).finally(()=>{
                state.inFlight=false;
                if(state.closed&&!map.has(chat))void send("paused");
                else if(!state.closed&&sent!==state.current())state.tick();
            });
        };
        state.close=()=>{
            if(state.closed)return;
            state.closed=true;clearInterval(state.interval);clearTimeout(state.deadline);
            if(map.get(chat)===state){map.delete(chat);void send("paused");}
        };
        state.interval=setInterval(state.tick,refreshMs);
        state.deadline=setTimeout(state.close,maxMs);
        state.interval.unref?.();state.deadline.unref?.();
    }
    const before=state.current();
    state.count++;
    if(type==="recording")state.recording++;
    if(state.count===1||before!==state.current())state.tick();
    let stopped=false;
    return ()=>{
        if(stopped)return;
        stopped=true;
        const previous=state.current();
        if(type==="recording")state.recording--;
        if(--state.count===0)state.close();
        else if(previous!==state.current())state.tick();
    };
}
async function withTyping(ctx,work,options){
    const stop=startTyping(ctx,options);
    try{return await work();}
    finally{stop();}
}
module.exports={startTyping,withTyping};
