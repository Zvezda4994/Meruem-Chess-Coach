/* The free coach. The page posts a chat here, this asks a Workers AI model and streams the answer back.
   There are no keys: the model is reached through the AI binding, which only this Worker has.
   All settings are in wrangler.toml. */
const QUICK_TOKENS=250,DEEP_TOKENS=700;      // longest answer for move comments / breakdowns and questions
const MAX_MESSAGES=10,MAX_CHARS=14000,MAX_BYTES=40000;
const SYSTEM=`You are the coach on a chess training site. Only talk about chess and the position you are given. If you are asked for anything else, say in one sentence that you only do chess.
Trust the engine lines and facts in the message over your own reading of the board, and never invent a line. Write plain text without markdown.`;

export default {
  async fetch(req,env){
    const origin=req.headers.get("origin")||"";
    const allowed=(env.ALLOWED_ORIGINS||"").split(",").map(s=>s.trim()).filter(Boolean);
    if(!allowed.includes(origin))return new Response("Not allowed",{status:403});
    const cors={"access-control-allow-origin":origin,"vary":"origin"};
    const fail=(status,error)=>Response.json({error},{status,headers:cors});
    if(req.method==="OPTIONS")return new Response(null,{status:204,headers:{...cors,"access-control-allow-methods":"POST","access-control-allow-headers":"content-type","access-control-max-age":"86400"}});
    if(req.method!=="POST")return fail(405,"post_only");

    const size=Number(req.headers.get("content-length"));
    if(!size||size>MAX_BYTES)return fail(413,"too_long");
    let body;try{body=await req.json();}catch(e){return fail(400,"bad_request");}
    const chat=readChat(body);
    if(!chat)return fail(400,"bad_request");
    if(chat.chars>MAX_CHARS)return fail(413,"too_long");

    const maxTokens=body.tier==="quick"?QUICK_TOKENS:DEEP_TOKENS;
    let quota;
    try{
      const cost=neurons(chat.chars+SYSTEM.length,maxTokens,env);
      const stub=env.QUOTA.get(env.QUOTA.idFromName("site"));
      const res=await stub.fetch("https://quota/",{method:"POST",body:JSON.stringify({client:await clientId(req),cost,
        perMinute:setting(env,"PER_MINUTE"),perDay:setting(env,"PER_DAY"),siteNeurons:setting(env,"DAILY_NEURONS")})});
      quota=await res.json();
    }catch(e){
      // no working counter means no limits, so stop here
      console.error("quota",e);return fail(503,"unavailable");
    }
    if(!quota.ok)return fail(429,quota.reason);

    try{
      const stream=await env.AI.run(env.MODEL,{messages:[{role:"system",content:SYSTEM},...chat.messages],max_tokens:maxTokens,stream:true,
        chat_template_kwargs:{enable_thinking:false}});
      return new Response(stream,{headers:{...cors,"content-type":"text/event-stream","cache-control":"no-store"}});
    }catch(e){
      console.error("ai",e);
      // 3036 is Cloudflare's "daily free allocation used up"
      return /3036|daily free allocation/i.test(String(e&&e.message))?fail(429,"site_day"):fail(503,"unavailable");
    }
  }
};

function setting(env,name){const n=Number(env[name]);if(!(n>0))throw new Error("Set "+name+" in wrangler.toml");return n;}

/* Only user and assistant text gets through, so a caller can't swap the system prompt, model or length. */
export function readChat(body){
  const list=body&&body.messages;
  if(!Array.isArray(list)||!list.length||list.length>MAX_MESSAGES)return null;
  const messages=[];let chars=0;
  for(const m of list){
    if(!m||(m.role!=="user"&&m.role!=="assistant")||typeof m.content!=="string"||!m.content.trim())return null;
    messages.push({role:m.role,content:m.content});chars+=m.content.length;
  }
  return messages[0].role==="user"&&messages[messages.length-1].role==="user"?{messages,chars}:null;
}
/* What a request could cost at most. English is about 4 characters per token; I count 2 to stay on the safe side,
   and assume the answer uses every token it is allowed. */
export function neurons(chars,maxTokens,env){
  return Math.ceil((chars/2*setting(env,"NEURONS_PER_M_INPUT")+maxTokens*setting(env,"NEURONS_PER_M_OUTPUT"))/1e6);
}
/* One id per visitor. IPv6 homes get a whole /64, so only the first half counts. Hashed, so no raw IPs are stored. */
export async function clientId(req){
  let ip=req.headers.get("cf-connecting-ip")||"unknown";
  if(ip.includes(":")){
    const [head,tail]=ip.split("::");const a=head?head.split(":"):[],b=tail?tail.split(":"):[];
    ip=(tail===undefined?a:[...a,...Array(Math.max(0,8-a.length-b.length)).fill("0"),...b]).slice(0,4).map(x=>parseInt(x,16).toString(16)).join(":");
  }
  const h=await crypto.subtle.digest("SHA-256",new TextEncoder().encode("coach|"+ip));
  return [...new Uint8Array(h)].slice(0,12).map(b=>b.toString(16).padStart(2,"0")).join("");
}

/* Counts requests per visitor and neurons for the whole site. There is one instance, so the numbers are exact.
   Everything is wiped at the first request of a new UTC day, which is also when Cloudflare resets the free neurons. */
export class Quota{
  constructor(state){this.store=state.storage;}
  async fetch(req){return Response.json(await this.take(await req.json(),Date.now()));}
  async take({client,cost,perMinute,perDay,siteNeurons},now){
    const day=new Date(now).toISOString().slice(0,10),minute=Math.floor(now/60000);
    let site=await this.store.get("site");
    if(!site||site.day!==day){await this.store.deleteAll();site={day,neurons:0};}
    const c=(await this.store.get("c:"+client))||{day:0,minute:0,inMinute:0};
    if(c.minute!==minute){c.minute=minute;c.inMinute=0;}
    if(c.inMinute>=perMinute)return {ok:false,reason:"minute"};
    if(c.day>=perDay)return {ok:false,reason:"visitor_day"};
    if(site.neurons+cost>siteNeurons)return {ok:false,reason:"site_day"};
    c.day++;c.inMinute++;site.neurons+=cost;
    await this.store.put({site,["c:"+client]:c});
    return {ok:true};
  }
}
