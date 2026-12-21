const test=require("node:test");const assert=require("node:assert/strict");
const fs=require("fs");const path=require("path");
const root=path.join(__dirname,"..");const read=f=>fs.readFileSync(path.join(root,f),"utf8");
const mod={exports:{}};
new Function("module","exports","window",read("vendor/chess.js")+";module.exports.Chess=Chess;")(mod,mod.exports,{});
globalThis.Chess=mod.exports.Chess;
new Function(read("js/position.js"))();
const {positionKey,setupFen}=globalThis.Position;
const win={};new Function("window",read("data/openings.js"))(win);
const START="rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const after=line=>{const g=new Chess();for(const m of line.split(" "))assert.ok(g.move(m),m);return g.fen();};
const mapOf=fen=>{const g=new Chess(fen),m={};for(const f of "abcdefgh")for(let r=1;r<=8;r++){const p=g.get(f+r);if(p)m[f+r]=p;}return m;};

test("the same position gets the same key whatever the move order",()=>{
  const a=positionKey(after("d4 Nf6 c4 e6 Nf3")),b=positionKey(after("Nf3 Nf6 c4 e6 d4"));
  assert.equal(a,b);assert.equal(win.OPENINGS[b][0],"E10");
});
test("en passant stays in the key only when it can be played",()=>{
  assert.match(positionKey(after("e4")),/ -$/);
  assert.match(positionKey(after("e4 a6 e5 d5")),/ d6$/);
});
test("every key in the opening data is in the normalised form",()=>{
  const keys=Object.keys(win.OPENINGS);assert.ok(keys.length>3800);
  for(const k of keys)assert.equal(positionKey(k+" 0 1"),k);
});
test("an unchanged board keeps the pasted FEN",()=>{
  for(const f of ["rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3","r3k2r/8/8/8/8/8/8/R3K2R w - - 5 20"])
    assert.equal(setupFen(mapOf(f),"w",f),f);
});
test("a changed board or side to move gets a fresh FEN",()=>{
  const m=mapOf(START);assert.equal(setupFen(m,"b",START),START.replace(" w "," b "));
  delete m.h1;assert.equal(setupFen(m,"w",START),"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBN1 w Qkq - 0 1");
  assert.equal(setupFen({e1:{type:"k",color:"w"},e8:{type:"k",color:"b"}},"w",null),"4k3/8/8/8/8/8/8/4K3 w - - 0 1");
});
