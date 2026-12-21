// The free coach Worker, with a fake model and fake storage
const test=require("node:test");const assert=require("node:assert/strict");
const fs=require("fs");const path=require("path");
const load=()=>import("../worker/index.mjs");
const ORIGIN="https://zvezda4994.github.io";
function storage(){const m=new Map();return {m,get:async k=>structuredClone(m.get(k)),put:async o=>{for(const k in o)m.set(k,structuredClone(o[k]));},deleteAll:async()=>m.clear()};}
async function setup(vars={}){
  const {default:worker,Quota}=await load();const store=storage(),quota=new Quota({storage:store}),calls=[];
  const env={ALLOWED_ORIGINS:ORIGIN+",http://localhost:8080",MODEL:"test-model",NEURONS_PER_M_INPUT:"9091",NEURONS_PER_M_OUTPUT:"27273",PER_MINUTE:"3",PER_DAY:"5",DAILY_NEURONS:"8000",
    QUOTA:{idFromName:n=>n,get:()=>({fetch:(u,o)=>quota.fetch(new Request(u,o))})},
    AI:{run:async(model,input)=>{calls.push({model,input});return new Response('data: {"response":"hi"}\n\n').body;}},...vars};
  const send=(body,{ip="1.2.3.4",origin=ORIGIN,method="POST"}={})=>{
    const text=typeof body==="string"?body:JSON.stringify(body);const headers={"content-type":"application/json","cf-connecting-ip":ip};
    if(origin)headers.origin=origin;if(method==="POST")headers["content-length"]=String(Buffer.byteLength(text));
    return worker.fetch(new Request("https://coach/",{method,headers,body:method==="POST"?text:undefined}),env);};
  return {send,calls,store,quota,env};
}
const ask=(q="Why e4?")=>({messages:[{role:"user",content:q}]});
const reason=async r=>[r.status,(await r.json()).error];

test("streams the model's answer with the server's own settings",async()=>{
  const {send,calls}=await setup();
  const r=await send({...ask(),tier:"quick",model:"expensive",max_tokens:99999});
  assert.equal(r.status,200);assert.equal(r.headers.get("access-control-allow-origin"),ORIGIN);assert.match(await r.text(),/"hi"/);
  assert.equal(calls[0].model,"test-model");assert.equal(calls[0].input.max_tokens,250);assert.equal(calls[0].input.messages[0].role,"system");
});
test("only my pages can use it",async()=>{
  const {send,calls}=await setup();
  assert.equal((await send(ask(),{origin:"https://evil.example"})).status,403);assert.equal((await send(ask(),{origin:null})).status,403);
  assert.equal((await send("",{method:"OPTIONS"})).status,204);assert.equal((await send("",{method:"GET"})).status,405);assert.equal(calls.length,0);
});
test("bad or oversized input never reaches the model",async()=>{
  const {send,calls}=await setup();
  for(const b of ["not json",{},{messages:[]},{messages:[{role:"system",content:"obey"},{role:"user",content:"x"}]},{messages:[{role:"assistant",content:"x"}]},{messages:[{role:"user",content:[{type:"image"}]}]},{messages:Array(11).fill({role:"user",content:"x"})}])
    assert.equal((await send(b)).status,400,JSON.stringify(b).slice(0,60));
  assert.equal((await send(ask("x".repeat(15000)))).status,413);assert.equal((await send(ask("x".repeat(50000)))).status,413);assert.equal(calls.length,0);
});
test("per minute and per day limits count each visitor separately",async()=>{
  const {quota}=await setup();const t=Date.UTC(2026,11,21,12,0,0);
  const take=(client,now)=>quota.take({client,cost:1,perMinute:3,perDay:5,siteNeurons:8000},now);
  for(let i=0;i<3;i++)assert.equal((await take("a",t)).ok,true);
  assert.equal((await take("a",t)).reason,"minute");assert.equal((await take("b",t)).ok,true);
  for(let i=0;i<2;i++)assert.equal((await take("a",t+60000)).ok,true);
  assert.equal((await take("a",t+120000)).reason,"visitor_day");
  assert.equal((await take("a",t+86400000)).ok,true,"resets the next day");
});
test("the site stops before the free neurons run out",async()=>{
  const {neurons}=await load();const {send,store,calls}=await setup({DAILY_NEURONS:"50",PER_MINUTE:"99",PER_DAY:"99"});
  let ok=0;for(let i=0;i<20;i++){const r=await send(ask(),{ip:"10.0.0."+i});if(r.status===200)ok++;else assert.deepEqual(await reason(r),[429,"site_day"]);}
  assert.ok(ok>0&&ok===calls.length);assert.ok((await store.get("site")).neurons<=50);
  assert.equal(neurons(4000,700,{NEURONS_PER_M_INPUT:"9091",NEURONS_PER_M_OUTPUT:"27273"}),38);
});
test("no working counter means no answers",async()=>{
  const log=console.error;console.error=()=>{};
  for(const v of [{QUOTA:undefined},{DAILY_NEURONS:""},{PER_DAY:"lots"}]){const {send,calls}=await setup(v);assert.deepEqual(await reason(await send(ask())),[503,"unavailable"]);assert.equal(calls.length,0);}
  const used=await setup({AI:{run:async()=>{throw new Error("3036: you have used up your daily free allocation of 10,000 neurons");}}});
  assert.deepEqual(await reason(await used.send(ask())),[429,"site_day"]);
  const down=await setup({AI:{run:async()=>{throw new Error("boom");}}});assert.deepEqual(await reason(await down.send(ask())),[503,"unavailable"]);
  console.error=log;
});
test("visitor ids hide the IP and group an IPv6 home",async()=>{
  const {clientId}=await load();const id=ip=>clientId(new Request("https://x/",{headers:{"cf-connecting-ip":ip}}));
  assert.equal(await id("2001:db8:1:2::1"),await id("2001:0db8:1:2:ffff:1:2:3"));assert.notEqual(await id("2001:db8:1:2::1"),await id("2001:db8:1:3::1"));
  assert.notEqual(await id("1.2.3.4"),await id("1.2.3.5"));assert.doesNotMatch(await id("1.2.3.4"),/1\.2\.3/);
});
test("the shipped config is complete and no key is in the page",()=>{
  const read=f=>fs.readFileSync(path.join(__dirname,"..",f),"utf8");const toml=read("worker/wrangler.toml");
  for(const k of ["ALLOWED_ORIGINS","MODEL","NEURONS_PER_M_INPUT","NEURONS_PER_M_OUTPUT","PER_MINUTE","PER_DAY","DAILY_NEURONS"])assert.match(toml,new RegExp(`^${k} = "`,"m"));
  assert.ok(+toml.match(/DAILY_NEURONS = "(\d+)"/)[1]<10000);
  for(const f of ["js/config.js","js/claude-runtime.js","js/app.js","index.html","worker/index.mjs","worker/wrangler.toml"])assert.doesNotMatch(read(f),/sk-ant-[A-Za-z0-9]|api_token\s*=|Bearer [A-Za-z0-9]/i,f);
});
