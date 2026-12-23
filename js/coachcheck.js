/* Checks what the free coach wrote against the board. The small model sometimes mixes up whose piece is whose, or
   explains a draw with a capture that isn't possible. Claims about pieces, moves, captures, attacks, forced moves
   and checkmate are compared with the positions and engine lines it was given. General advice isn't checked.
   Needs chess.js (global Chess). */
(function(root){
"use strict";
const T={pawn:"p",knight:"n",bishop:"b",rook:"r",queen:"q",king:"k"};
const P="(pawn|knight|bishop|rook|queen|king)",O="(?:(your|their|the bot's|the opponent's|white's|black's|the white|the black|white|black|the|a) )?",SQ="([a-h][1-8])";
const GAP=`((?:(?!(?:pawn|knight|bishop|rook|queen|king|with)\\b)[\\w']+ ){0,4}?)`;   // a few words, but not another piece
const VALUE={p:1,n:3,b:3,r:5,q:9,k:0};
function balance(g,c){let t=0;for(const s of SQUARES){const p=g.get(s);if(p)t+=(p.color===c?1:-1)*VALUE[p.type];}return t;}
const other=c=>c==="w"?"b":"w";
function passed(fen){            // same position with the other side to move, or null
  const p=fen.split(" ");if(new Chess(fen).in_check())return null;
  p[1]=other(p[1]);p[3]="-";const f=p.join(" "),g=new Chess();
  return g.validate_fen(f).valid&&g.load(f)?f:null;
}
/* lines: [{fen,moves}], where moves are chess.js moves played in order from fen. me: "w", "b" or null.
   said: more moves that were named to the coach. whole: the text is about a whole game, so any position in it counts. */
function context({fen,lines=[],me=null,said=[],mate=false,whole=false}){
  const byFen=new Map(),moves=[...said],steps=[],soon=new Set();let won=0;
  const at=f=>{
    if(!byFen.has(f)){const g=new Chess(f),t=passed(f);byFen.set(f,{g,legal:g.moves({verbose:true}),threats:t?new Chess(t).moves({verbose:true}):[]});}
    return byFen.get(f);
  };
  soon.add(at(fen));
  for(const l of lines){
    const g=new Chess(l.fen),mover=g.turn(),bal=[balance(g,mover)],played=[],after=[];at(l.fen);
    for(const m of l.moves){const x=g.move({from:m.from,to:m.to,promotion:m.promotion});if(!x)break;played.push(x);after.push(at(g.fen()));if(whole||after.length<3)soon.add(at(g.fen()));bal.push(balance(g,mover));}
    played.forEach((m,i)=>steps.push({m,after:after.slice(i)}));moves.push(...played);
    // material won for good, whoever wins it: the last two positions must agree, so half a trade doesn't count
    const end=bal.map(v=>v-bal[0]),b=end[end.length-1],a=g.in_checkmate()?b:end[end.length-2];
    if(bal.length>2||g.in_checkmate())won=Math.max(won,Math.min(a,b),Math.min(-a,-b));
  }
  const pos=[...byFen.values()];
  return {me,moves,pos,soon:[...soon],steps,won,mate:mate||pos.some(p=>p.g.in_checkmate()),stalemate:pos.some(p=>p.g.in_stalemate())};
}
function colorOf(owner,me){
  if(!owner)return null;
  if(/^(the )?white/.test(owner))return "w";if(/^(the )?black/.test(owner))return "b";
  if(!me)return null;
  return owner==="your"?me:/^(their|the bot's|the opponent's)$/.test(owner)?other(me):null;
}
// does a piece on `from` bear on `to`? Pins don't matter here.
function attacks(g,from,to){
  const p=g.get(from),dx=to.charCodeAt(0)-from.charCodeAt(0),dy=to[1]-from[1],ax=Math.abs(dx),ay=Math.abs(dy);
  if(!p||from===to)return false;
  if(p.type==="n")return ax*ay===2;
  if(p.type==="k")return ax<=1&&ay<=1;
  if(p.type==="p")return ax===1&&dy===(p.color==="w"?1:-1);
  if(!(ax===ay&&p.type!=="r")&&!((!dx||!dy)&&p.type!=="b"))return false;
  for(let i=1;i<Math.max(ax,ay);i++)if(g.get(String.fromCharCode(from.charCodeAt(0)+Math.sign(dx)*i)+(+from[1]+Math.sign(dy)*i)))return false;
  return true;
}
const SQUARES=[..."abcdefgh"].flatMap(f=>[1,2,3,4,5,6,7,8].map(r=>f+r));
const attackers=(g,to,color,type)=>SQUARES.filter(s=>{const p=g.get(s);return p&&(!color||p.color===color)&&(!type||p.type===type)&&attacks(g,s,to);});

function check(text,ctx){
  const bad=[];const add=(what,why)=>{if(!bad.some(b=>b.what===what))bad.push({what,why});};
  let scope,all,just;const has=f=>scope.some(f);
  const look=(pos,extra)=>{scope=pos;just=extra;all=[...extra,...pos.flatMap(p=>[...p.legal,...p.threats])];};
  const clean=text.replace(/[’‘]/g,"'").replace(/\*\*/g,"");
  const sans=new Set(ctx.moves.map(m=>m.san.replace(/[+#]/g,"")));
  for(const m of clean.matchAll(/\b(O-O-O|O-O|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8](?:=[QRBN])?)(?![a-z0-9])|\(([a-h][1-8](?:=[QRBN])?)[+#]?\)/g)){
    const s=m[1]||m[2];if(!sans.has(s))add(s,"is not one of the moves given");
  }
  for(const raw of clean.split(/(?<=[.!?])\s+|\n+/)){
    const s=raw.replace(/\([^)]*\)/g," ").replace(/\s+/g," ").trim().toLowerCase();if(!s)continue;
    const tip=s.startsWith("tip:");
    // "If you play X, ..." is about the board after X, not the board now
    const x=/^(?:if|after|once|when|by)\b/.test(s)&&raw.split(",")[0].match(/\(([^)\s]+)\)/),then=x?ctx.steps.filter(t=>t.m.san.replace(/[+#]/g,"")===x[1].replace(/[+#]/g,"")):[];
    if(then.length)look([...new Set(then.flatMap(t=>t.after))],then.map(t=>t.m));
    // positions deep in a line only count when the sentence is about what comes later
    else look(/\b(after|then|follow\w*|next|finally|eventually|later|once|line|sequence|continu\w+)\b/.test(s)?ctx.pos:ctx.soon,[]);
    const re=x=>s.matchAll(new RegExp(x,"g"));
    for(const m of re(`\\b${O}(?:\\w+ )??${P} (?:is |sitting |now |currently )*(?:on|at) ${SQ}`)){
      const c=colorOf(m[1],ctx.me);
      if(!has(({g})=>{const p=g.get(m[3]);return p&&p.type===T[m[2]]&&(!c||p.color===c);})&&!just.some(x=>x.captured===T[m[2]]&&x.to===m[3]&&x.color!==c))add(m[0],"there is no such piece there");
    }
    for(const m of re(`\\b${O}(?:\\w+ )??${P} ${GAP}to ${SQ}`)){
      if(/\b(from|not|never|no|can't|cannot)\b/.test(m[3]))continue;
      const c=colorOf(m[1],ctx.me);
      if(!ctx.moves.some(x=>x.piece===T[m[2]]&&x.to===m[4]&&(!c||x.color===c)))add(m[0],"is not one of the moves given");
    }
    for(const m of re(`\\b${O}${P} ${GAP}(?:takes?|captures?|taking|capturing|wins?|winning) (?:(your|their|white's|black's|the white|the black|the|a) )?(?:\\w+ )??(?:${P}(?: on ${SQ})?|${SQ})`)){
      if(/\b(not|never|no|can't|cannot)\b/.test(m[3])||/\bwinn?/.test(m[0])&&!m[5])continue;
      const c=colorOf(m[1],ctx.me),v=colorOf(m[4],ctx.me),to=m[6]||m[7];
      if(!all.some(x=>x.captured&&x.piece===T[m[2]]&&(!m[5]||x.captured===T[m[5]])&&(!to||x.to===to)&&(!c||x.color===c)&&(!v||x.color!==v)))add(m[0],"that capture isn't possible");
    }
    for(const m of re(`\\b(defend(?:s|ing)?|protect(?:s|ing)?|guard(?:s|ing)?|attack(?:s|ing)?|eye(?:s|ing)?|target(?:s|ing)?|threaten(?:s|ing)?|hit(?:s|ting)?|pressur(?:es?|ing)|pressure on|aim(?:s|ing)?(?: \\w+)? at) ((?:[\\w']+ ){0,5}?)${SQ}`)){
      const before=s.slice(0,m.index),who=[...before.matchAll(new RegExp(`\\b${O}${P}\\b|\\byou\\b`,"g"))];
      // any piece named earlier in the sentence may be the one meant; one without an owner belongs to the side last named
      let c=ctx.me;const by=[];
      for(const w of who){if(!w[2])c=ctx.me;else{c=colorOf(w[1],ctx.me)||c;by.push([c,T[w[2]]]);}}
      if(!by.length)by.push([c,null]);
      if(/\b(it|this|that|which)\b/.test(before))by.push([null,null]);
      const guards=/^(defend|protect|guard)/.test(m[1]);
      if(!has(({g})=>by.some(([c,type])=>attackers(g,m[3],c,type).some(a=>{const t=g.get(m[3]);return !t||(t.color===g.get(a).color)===guards;}))))add(m[0],guards?"nothing there defends it":"nothing of that side attacks that square");
    }
    for(const m of re(`\\b(?:forc(?:es|ed|ing|e)|must|has to|have to|only)\\b[^.;:,]*?\\bto ${SQ}`))
      if(!has(({legal})=>legal.length&&legal.every(x=>x.to===m[1]))&&!/mate\b|should|you must|you have to/.test(m[0]+s.slice(Math.max(0,m.index-4),m.index)))add(m[0],"that move isn't forced");
    if(tip)continue;
    if(/\b(?:no|isn't a|is not a|isn't any) (?:\w+ )?(?:piece|pawn)\b|\bempty\b/.test(s))for(const m of re(SQ))if(ctx.pos[0].g.get(m[1]))add(`nothing on ${m[1]}`,"that square is occupied");
    if(/\b(?:can't|cannot|can not|not able to|unable to|no way to|(?:no|any) pieces? (?:that|which|to))\b/.test(s)&&/\b(?:tak|captur|reach)/.test(s))
      for(const m of re(SQ))if(ctx.pos[0].legal.some(x=>x.captured&&x.to===m[1]))add(`can't take on ${m[1]}`,"that capture is legal");
    // "there is no way to pin it" can't be backed by a few engine lines
    if(/\b(?:no way|no good way|impossible|not possible|can't|cannot|can not|unable|not able|(?:no|any) (?:moves?|pieces?|tactics?|threats?)\b.*\bto)\b.*\b(?:pin|fork|skewer|trap|win|check|checkmate|castle|promote|attack|threaten)\b/.test(s)&&!/\b(?:king|they|white|black)\b[^,]*\b(?:can't|cannot|no way)\b/.test(s))add("what isn't possible","nothing given says that");
    if(/\bfor free\b|\bfree (?:pawn|piece|knight|bishop|rook|queen|material)\b/.test(s)&&ctx.won<1)add("free","no line given ends with more material");
    if(/\bspace\b/.test(s))add("space","the facts don't mention space");
    for(const m of re(`\\b(?:leav(?:es|ing)|left) (your|their|white's|black's) ${P}(?: on ${SQ})? (?:\\w+ )?(unprotected|undefended|unguarded|hanging|loose|en prise|open to (?:attack|capture))`)){
      const c=colorOf(m[1],ctx.me);
      if(!c)continue;
      const takes=all.filter(x=>x.captured===T[m[2]]&&x.color!==c&&(!m[3]||x.to===m[3]));
      if(!takes.length)add(m[0],"nothing can take it");
      else if(/^un/.test(m[4])&&!has(({g})=>takes.some(x=>{const p=g.get(x.to);return p&&p.color===c&&p.type===T[m[2]]&&!attackers(g,x.to,c).length;})))add(m[0],"it is defended");
    }
    for(const m of re(`\\b(?:wins?|winning|won|gains?|gaining|picks? up) (?:(?:you|them|white|black) )?(?:(?:a|an|the|your|their|white's|black's|some|major|minor|free|extra|valuable) )*(piece|material|pawn|knight|bishop|rook|queen)\\b`))
      if(ctx.won<({piece:2,knight:2,bishop:2,rook:2,queen:3,material:2}[m[1]]||1)&&!/\b(chance|not|n't)\b/.test(s.slice(Math.max(0,m.index-12),m.index)))add(m[0],"no line given ends with that much more material");
    if(/\bcheckmat|\bmates?\b/.test(s)&&!ctx.mate&&!/\b(?:no|not|never|n't|without)\b.*\b(?:checkmat|mate)/.test(s))add("checkmate","no line given ends in checkmate");
    if(/\bstalemat/.test(s)&&!ctx.stalemate)add("stalemate","no line given ends in stalemate");
  }
  return bad;
}
/* Ask, check, and ask once more with the mistakes listed. Returns null if the second answer is wrong too,
   or if there isn't one because a limit was reached. */
async function ask(sample,messages,opts,ctx){
  const msgs=typeof messages==="string"?[{role:"user",content:messages}]:messages.slice();
  for(let i=0;i<2;i++){
    let res;
    try{res=await sample(msgs,{...opts,onText:null});}
    catch(e){if(!i||opts.signal&&opts.signal.aborted)throw e;return null;}
    const bad=check(res.text,ctx);if(!bad.length)return res;
    msgs.push({role:"assistant",content:res.text},{role:"user",content:`Some of that is wrong:\n${bad.map(b=>`- "${b.what}": ${b.why}.`).join("\n")}\nWrite the answer again without those claims. Follow the same rules and don't mention the correction.`});
  }
  return null;
}
root.CoachCheck={context,check,ask,attackers};
})(typeof window!=="undefined"?window:globalThis);
