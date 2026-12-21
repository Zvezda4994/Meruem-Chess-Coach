// Which coach the page talks to, and how it reads the answers
const test=require("node:test");const assert=require("node:assert/strict");
const fs=require("fs");const path=require("path");
const src=fs.readFileSync(path.join(__dirname,"..","js","claude-runtime.js"),"utf8");
function page({key="",url="",reply}){
  const calls=[],store={"mbm-anthropic-key":key};const window={COACH_URL:url};
  const localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>store[k]=v,removeItem:k=>delete store[k]};
  const fetch=async(u,o)=>{calls.push({url:u,...o});return reply();};
  new Function("window","localStorage","fetch",src)(window,localStorage,fetch);return {window,calls};
}
const sse=(...e)=>()=>new Response(e.map(x=>`data: ${typeof x==="string"?x:JSON.stringify(x)}\n\n`).join(""));
const URL_="https://coach.test/";

test("no key and no Worker means no coach",async()=>{
  const {window}=page({});assert.equal(await window.claude.use("sample"),null);assert.equal(window.MBMKey.free(),false);
});
test("without a key it uses the free coach and sends no key",async()=>{
  const {window,calls}=page({url:URL_,reply:sse({response:"**Good** "},{choices:[{delta:{content:"move.",reasoning_content:"hidden"}}]},{choices:[]},"[DONE]")});
  const sample=await window.claude.use("sample");const seen=[];
  const r=await sample("hi",{modelTier:"quick",onText:t=>seen.push(t.text)});
  assert.equal(r.text,"Good move.");assert.equal(seen.at(-1),"Good move.");assert.equal(calls[0].url,URL_);
  assert.deepEqual(calls[0].headers,{"content-type":"application/json"});assert.deepEqual(JSON.parse(calls[0].body),{messages:[{role:"user",content:"hi"}],tier:"quick"});
  assert.deepEqual(await sample.limits(),{});
});
test("a saved key goes to Anthropic, never to the Worker",async()=>{
  const {window,calls}=page({key:"test-key",url:URL_,reply:sse({type:"content_block_start",index:0,content_block:{type:"text",text:""}},{type:"content_block_delta",index:0,delta:{type:"text_delta",text:"Hi"}},{type:"message_delta",delta:{stop_reason:"end_turn"}})});
  const sample=await window.claude.use("sample");assert.equal((await sample("hi")).text,"Hi");
  assert.equal(calls.length,1);assert.match(calls[0].url,/^https:\/\/api\.anthropic\.com\//);assert.ok((await sample.limits()).tools);
});
test("limits and empty answers come back as errors",async()=>{
  const limited=page({url:URL_,reply:()=>Response.json({error:"visitor_day"},{status:429})});
  await assert.rejects((await limited.window.claude.use("sample"))("hi"),e=>e.code==="rate_limited"&&e.reason==="visitor_day");
  const empty=page({url:URL_,reply:sse("[DONE]")});await assert.rejects((await empty.window.claude.use("sample"))("hi"),e=>e.code==="error");
});
