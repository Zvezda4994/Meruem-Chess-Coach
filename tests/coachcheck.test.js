const test=require("node:test");const assert=require("node:assert/strict");
const fs=require("fs");const path=require("path");
const root=path.join(__dirname,"..");const read=f=>fs.readFileSync(path.join(root,f),"utf8");
const mod={exports:{}};
new Function("module","exports","window",read("vendor/chess.js")+";module.exports.Chess=Chess;")(mod,mod.exports,{});
globalThis.Chess=mod.exports.Chess;
new Function(read("js/coachcheck.js"))();
const {context,check,ask}=globalThis.CoachCheck;
// lines are written as "Nf3 Nc6"
const board=(fen,me,...lines)=>context({fen,me,lines:lines.map(l=>{const g=new Chess(fen);return {fen,moves:l.split(" ").map(s=>{const m=g.move(s);assert.ok(m,s);return m;})};})});
const wrong=(text,ctx,what)=>{const b=check(text,ctx);assert.ok(b.some(x=>what.test(x.what)),`${text}\n${JSON.stringify(b)}`);};
const fine=(text,ctx)=>assert.deepEqual(check(text,ctx),[]);

const stale=board("7k/8/8/6K1/8/8/8/5Q2 w - - 0 1",null,"Qf7","Kg6 Kg8 Qf7+ Kh8 Qg7#");
const legal=board("r2qkbnr/ppp2ppp/2np4/4p3/2B1P1b1/2N2N1P/PPPP1PP1/R1BQK2R b KQkq - 0 5","b","Bh5 g4 Bg6 d4 Nf6","Be6 Bxe6 fxe6 d4 exd4","Bxf3 Qxf3 Qd7");
const italian=board("r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3","b","Bc5 O-O Nf6 d3 d6","Nf6 d3 Be7 Nc3 d6");
const liver=board("r1bqkb1r/ppp2ppp/2n5/3np1N1/2B5/8/PPPP1PPP/RNBQK2R w KQkq - 0 6","w","Nxf7 Kxf7 Qf3+ Ke6 Nc3","d4 Nxd4 c3 b5 Bd3");
const back=board("3r2k1/1p3ppp/8/8/8/1Q6/5PPP/3R2K1 w - - 0 1","w","Qxb7 Rxd1#","Rxd8#");

test("false claims the free model really made are caught",()=>{
  wrong("Your move results in a draw because the king can simply take your queen.",stale,/king can simply take/);
  wrong("Right now, their bishop on g4 is attacking your knight on f3, and you must decide how to handle that pressure.",legal,/their bishop on g4/);
  wrong("If you play bishop to c5 (Bc5), you develop a piece and eye the weak f7 square.",italian,/f7/);
  wrong("You can then follow up with queen to f3 (Qf3), putting their king in check. This forces their king to move to e6 (Ke6).",liver,/forces/);
});
test("true explanations pass",()=>{
  fine("After your king to g6 (Kg6), their king must go to g8 (Kg8). Then play queen to f7 (Qf7) with check. Their king will move back to h8 (Kh8), and you deliver queen to g7 (Qg7) for checkmate.",stale);
  fine("White's king to g6 is better. The move played is stalemate, because the black king has no legal move.",stale);
  fine("Bishop to h5 (Bh5) is not safe. Their pawn can push to g4, and your bishop on g4 is already attacked by their pawn on h3. Your bishop on g4 is attacking their knight on f3.",legal);
  fine("If you play bishop to c5 (Bc5), your bishop looks at their pawn on f2. Bishop to c5 attacks the pawn on f2.",italian);
  fine("Your knight takes the pawn on f7. After the king takes your knight, your queen to f3 gives check.",liver);
  fine("If you take on b7, their rook takes your rook on d1 (Rxd1#), which is checkmate. Your rook takes the rook on d8 (Rxd8#) wins at once. Tip: Look for checks before you capture.",back);
});
test("trades aren't wins, defended isn't undefended, and \"if\" means after the move",()=>{
  wrong("Taking the knight on f3 is better because it wins a piece.",legal,/wins a piece/);
  wrong("Moving your bishop to h5 leaves your pawn on e5 unprotected.",legal,/e5 unprotected/);
  wrong("If you play bishop to h5 (Bh5), their pawn can take your bishop on g4.",legal,/bishop on g4/);
  fine("Right now their pawn can take your bishop on g4.",legal);
  fine("Your rook takes the rook on d8, which wins a rook and is checkmate.",back);
  fine("Your queen capture leaves your rook on d1 undefended.",back);
  fine("If you play knight takes f7 (Nxf7), you capture their pawn. Your knight on f7 attacks their rook on h8.",liver);
});
test("true answers that were once rejected",()=>{
  fine("Your move was the best because your knight takes the pawn on f7 and attacks the black rook on h8, the queen on d8, and the pawn on e5.",liver);
  fine("Taking the pawn with queen takes b7 (Qxb7) is a blunder because the bot can force checkmate with their rook to d1.",back);
  fine("There is no sign that they can mate you right away.",italian);
  fine("You can force checkmate in 3 moves if you play king to g6 (Kg6).",stale);
});
test("empty squares, defenders and made-up reasons",()=>{
  wrong("There is no piece on c7 to capture.",italian,/c7/);
  wrong("Your bishop to c5 is good and your rook defends your pawn on e5.",italian,/e5/);
  fine("Your knight on c6 defends your pawn on e5.",italian);
  fine("Knight to f6 (Nf6) is good too. It develops a piece, defends your pawn on d7, and attacks their pawn on e4.",italian);
  wrong("Bishop to c5 is better for controlling space.",italian,/space/);
  wrong("You cannot take the knight on f3 because no piece can reach that square.",legal,/f3/);
  wrong("Their bishop takes your bishop for free.",legal,/free/);
  wrong("Based on the current position, there is no way to pin their knight.",legal,/possible/);
  fine("White's king has no way to escape the check.",board("8/8/8/8/8/8/8/K6k w - - 0 1",null,"Kb1"));
});
test("a piece that only gets there later in a line isn't there now",()=>{
  const qga=board("rnbqkbnr/ppp1pppp/8/3p4/2PP4/8/PP2PPPP/RNBQKBNR b KQkq - 0 2","b","dxc4 Nf3 c5 e3 cxd4","e6 Nc3 Nf6");
  wrong("Yes, you can take it with your pawn on d4 (dxc4).",qga,/pawn on d4/);
  wrong("Taking the pawn on c4 wins material.",qga,/material/);
  fine("Your pawn on d5 takes the pawn on c4 (dxc4). Later in the line your pawn takes the pawn on d4.",qga);
});
test("invented moves, pieces and mates are caught",()=>{
  wrong("You could also try knight to d4 (Nd4).",italian,/Nd4|knight to d4/);
  wrong("Your queen on h5 is strong.",italian,/queen on h5/);
  wrong("This leads to checkmate soon.",italian,/checkmate/);
  wrong("It leaves your queen unprotected.",italian,/queen/);
  wrong("The game is a stalemate.",italian,/stalemate/);
});
test("a wrong answer is asked for again, and dropped if it is still wrong",async()=>{
  const run=async(...answers)=>{const sent=[];const res=await ask(async(m,o)=>{sent.push(m.slice());assert.equal(o.onText,null);return {text:answers[sent.length-1]};},"prompt",{onText(){}},italian);return {res,sent};};
  let r=await run("Your queen on h5 is strong.","Your bishop to c5 is good.");
  assert.equal(r.res.text,"Your bishop to c5 is good.");assert.match(r.sent[1][2].content,/queen on h5/);
  r=await run("Your queen on h5 is strong.","Your queen on h4 is strong.");assert.equal(r.res,null);assert.equal(r.sent.length,2);
  r=await run("Your bishop to c5 is good.");assert.equal(r.sent.length,1);
  let n=0;const limited=async()=>{if(n++)throw {code:"rate_limited"};return {text:"Your queen on h5 is strong."};};
  assert.equal(await ask(limited,"prompt",{},italian),null);
  await assert.rejects(ask(async()=>{throw {code:"rate_limited"};},"prompt",{},italian));
});
