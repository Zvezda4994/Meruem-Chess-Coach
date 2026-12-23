/* Opens the real page in headless Chrome and uses it. Run with: npm run test:browser
   Needs Chrome installed. Set CHROME_PATH if it isn't in the usual place. No network needed apart from fonts. */
const assert=require("node:assert/strict");const http=require("http");const fs=require("fs");const path=require("path");
const {chromium}=require("playwright-core");
const root=path.join(__dirname,"..","..");
const TYPES={".html":"text/html",".js":"text/javascript",".mjs":"text/javascript",".css":"text/css",".wasm":"application/wasm"};
const server=http.createServer((req,res)=>{
  let f=path.join(root,decodeURIComponent(new URL(req.url,"http://x").pathname));
  if(f.endsWith(path.sep))f+="index.html";
  if(!f.startsWith(root)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){res.writeHead(404);res.end();return;}
  res.writeHead(200,{"content-type":TYPES[path.extname(f)]||"application/octet-stream"});fs.createReadStream(f).pipe(res);
});
let browser,base;
const tests=[];const test=(name,fn)=>tests.push({name,fn});
async function open({tab="play",storage={},...opts}={}){
  const ctx=await browser.newContext({viewport:{width:1200,height:900},...opts});
  await ctx.addInitScript(s=>{for(const k in s)if(localStorage.getItem(k)===null)localStorage.setItem(k,s[k]);},
    {"mbm-tab":tab,"mbm-settings":JSON.stringify({style:"engine",bot:"600",pause:false}),...storage});
  const page=await ctx.newPage();page.errors=[];page.on("pageerror",e=>page.errors.push(e.message));
  await page.goto(base);return page;
}
const status=(p,text)=>p.waitForFunction(t=>new RegExp(t).test(document.getElementById("statusText").textContent),text,{timeout:40000});
const type=async(p,t)=>{await p.fill("#mvInput",t);await p.press("#mvInput","Enter");};
const load=async(p,fen,button)=>{await p.click("#tabSetup");await p.fill("#fenInput",fen);await p.click("#fenLoad");await p.click(button);};
const text=(p,s)=>p.locator(s).innerText();

test("Stockfish grades a move and the bot answers",async()=>{
  const p=await open();await status(p,"Your move");
  await p.click('[data-sq="e2"]');await p.click('[data-sq="e4"]');
  await p.waitForFunction(()=>document.querySelectorAll("#moves .mv").length===2,null,{timeout:40000});
  assert.match(await text(p,"#fbBody"),/Best|Excellent|Good/);return p;
});
test("Maia loads and shows what people play",async()=>{
  const p=await open({storage:{"mbm-settings":JSON.stringify({style:"maia"})}});
  await p.waitForFunction(()=>/Maia is loaded/.test(document.getElementById("maiaNote").textContent),null,{timeout:50000});
  await status(p,"Your move");await p.click("#tabExplore");
  await p.waitForFunction(()=>document.querySelector("#exCands .chum"),null,{timeout:30000});return p;
});
test("typed moves, transpositions and stale messages",async()=>{
  const p=await open({tab:"explore"});await type(p,"nf3 nf6 c4 e6 d4");
  assert.match(await text(p,"#exEco"),/E10/);
  await type(p,"O-O");assert.match(await text(p,"#mvMsg"),/isn't a legal move/);
  await p.click("#tabFree");assert.equal(await p.locator("#mvMsg").isVisible(),false);return p;
});
test("a finished game says who won, not that mate is coming",async()=>{
  const p=await open({tab:"play"});await status(p,"Your move");
  await load(p,"7k/8/5K2/8/8/8/8/6Q1 w - - 0 1","#setupPlay");await status(p,"Your move");
  await type(p,"Qg7");await status(p,"Game over");
  assert.equal(await text(p,"#evalText"),"Checkmate, you win");assert.match(await text(p,"#reviewBody"),/You win/);return p;
});
test("a pasted FEN keeps en passant and castling rights",async()=>{
  const p=await open();await status(p,"Your move");
  await load(p,"rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3","#setupDone");
  await status(p,"White to move");await type(p,"exd6");await status(p,"Black to move");assert.match(await text(p,"#moves"),/exd6/);
  await load(p,"r3k2r/8/8/8/8/8/8/R3K2R w - - 5 20","#setupDone");await status(p,"White to move");
  await type(p,"O-O");assert.match(await text(p,"#mvMsg"),/isn't a legal move/);return p;
});
test("coaching with a key, and a clear message when the key is rejected",async()=>{
  const p=await open({tab:"play",storage:{"mbm-anthropic-key":"not-a-real-key"}});
  let status_=200;const cors={"access-control-allow-origin":"*","access-control-allow-headers":"*"};
  await p.route("https://api.anthropic.com/**",r=>r.request().method()==="OPTIONS"?r.fulfill({status:204,headers:cors}):r.fulfill({status:status_,headers:{...cors,"content-type":"text/event-stream"},
    body:[{type:"content_block_start",index:0,content_block:{type:"text",text:""}},{type:"content_block_delta",index:0,delta:{type:"text_delta",text:"Look at the center."}},{type:"message_delta",delta:{stop_reason:"end_turn"}}].map(e=>`data: ${JSON.stringify(e)}\n\n`).join("")}));
  await p.click("#talkBtn");await p.waitForFunction(()=>/Look at the center/.test(document.getElementById("coachTalk").textContent));
  status_=401;await p.fill("#askInput","What now?");await p.press("#askInput","Enter");
  await p.waitForFunction(()=>/rejected the saved key/.test(document.getElementById("keyState").textContent));return p;
});
test("the free coach works without a key and explains its limits",async()=>{
  const p=await open();const sent=[];let reply={status:200,body:'data: {"choices":[{"delta":{"content":"Develop **your** knight."}}]}\n\ndata: [DONE]\n\n'};
  const cors={"access-control-allow-origin":"*","access-control-allow-headers":"*"};
  await p.route("**/js/config.js",r=>r.fulfill({contentType:"text/javascript",body:'window.COACH_URL="https://coach.test/";'}));
  await p.route("https://coach.test/",r=>{if(r.request().method()==="POST")sent.push(r.request().postDataJSON());return r.fulfill({...reply,headers:{...cors,"content-type":"text/event-stream"}});});
  await p.reload();await status(p,"Your move");
  assert.match(await text(p,"#keyState"),/Using the free coach/);
  await p.fill("#askInput","Is Nf3 good?");await p.press("#askInput","Enter");
  await p.waitForFunction(()=>/Develop your knight/.test(document.getElementById("chat").textContent));
  const prompt=sent[0].messages[0].content;assert.match(prompt,/Engine check of Nf3/);assert.doesNotMatch(prompt,/check_move/);
  // a false claim is asked for again, then replaced with the engine's facts, and never shown
  const before=sent.length;reply={status:200,body:'data: {"choices":[{"delta":{"content":"Your queen on h5 is attacking f7."}}]}\n\ndata: [DONE]\n\n'};
  await p.fill("#askInput","Is e4 good?");await p.press("#askInput","Enter");
  await p.waitForFunction(()=>/couldn't check my answer/.test(document.getElementById("chat").textContent));
  assert.equal(sent.length,before+2);assert.doesNotMatch(await text(p,"#chat"),/queen on h5/);
  reply={status:429,body:'{"error":"visitor_day"}'};await p.fill("#askInput","And now?");await p.press("#askInput","Enter");
  await p.waitForFunction(()=>/all the free coaching for today/.test(document.getElementById("chat").textContent));
  await p.click("#tabExplore");assert.equal(await p.inputValue("#exAuto"),"click");
  await type(p,"e4");await p.waitForTimeout(500);assert.equal(await p.locator("#exExplainBtn").count(),0);return p;
});
for(const width of [320,375])test(`every tab fits a ${width}px phone`,async()=>{
  const p=await open({viewport:{width,height:700},isMobile:true,hasTouch:true});await status(p,"Your move");
  for(const t of ["Learn","Explore","Play","Free","Setup"]){
    await p.tap("#tab"+t);await p.waitForTimeout(300);
    const m=await p.evaluate(()=>{const r=id=>document.getElementById(id).getBoundingClientRect();return {page:document.documentElement.scrollWidth,board:r("board").bottom,palette:r("palette").top,shown:!document.getElementById("palette").hidden};});
    assert.ok(m.page<=width,`${t} is ${m.page}px wide`);if(m.shown)assert.ok(m.palette>=m.board,"the piece picker covers the board");
    await p.waitForFunction(()=>!/Analyzing|Loading|thinking/.test(document.getElementById("statusText").textContent),null,{timeout:20000});
  }
  return p;
});

(async()=>{
  await new Promise(r=>server.listen(0,"127.0.0.1",r));base=`http://127.0.0.1:${server.address().port}/`;
  browser=await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{channel:"chrome"});
  let failed=0;const queue=tests.slice();
  // three at a time: each page runs its own Stockfish
  await Promise.all([1,2,3].map(async()=>{for(let t;(t=queue.shift());){
    try{const p=await t.fn();assert.deepEqual(p.errors,[]);await p.context().close();console.log("ok   "+t.name);}
    catch(e){failed++;console.log(`FAIL ${t.name}\n     ${e.message}`);}
  }}));
  await browser.close();server.close();console.log(`${tests.length-failed} of ${tests.length} passed`);process.exit(failed?1:0);
})();
