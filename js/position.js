/* Small position helpers shared by the page, the build script and the tests. Needs chess.js (global Chess). */
(function(root){
"use strict";
/* Key for "same position": placement, side to move, castling, en passant.
   chess.js writes an en passant square after every two-square pawn push, even when nothing can capture there.
   Left in, the same position gets a different key depending on which move came last, so I drop it unless
   the capture is really possible. */
function positionKey(fen){
  const p=fen.split(" ").slice(0,4);
  if(p[3]!=="-"&&!new Chess(p.join(" ")+" 0 1").moves({verbose:true}).some(m=>m.flags.includes("e")))p[3]="-";
  return p.join(" ");
}
/* FEN for a set-up board. `loaded` is the FEN the board came from. If nothing was changed since, use it as is,
   so castling rights, en passant and move numbers survive. Otherwise work out castling from where the kings and rooks are. */
function setupFen(map,turn,loaded){
  const rows=[];
  for(let r=8;r>=1;r--){
    let row="",empty=0;
    for(const f of "abcdefgh"){
      const p=map[f+r];if(!p){empty++;continue;}
      if(empty){row+=empty;empty=0;}
      row+=p.color==="w"?p.type.toUpperCase():p.type;
    }
    rows.push(row+(empty||""));
  }
  const board=rows.join("/");
  if(loaded&&loaded.startsWith(`${board} ${turn} `))return loaded;
  const at=(s,t,c)=>{const p=map[s];return !!p&&p.type===t&&p.color===c;};
  let cs="";
  if(at("e1","k","w")){if(at("h1","r","w"))cs+="K";if(at("a1","r","w"))cs+="Q";}
  if(at("e8","k","b")){if(at("h8","r","b"))cs+="k";if(at("a8","r","b"))cs+="q";}
  return `${board} ${turn} ${cs||"-"} - 0 1`;
}
root.Position={positionKey,setupFen};
})(typeof window!=="undefined"?window:globalThis);
