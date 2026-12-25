/** Small web pages the Store adds as apps of the desktop. They run in this browser, not in the machine. */
export interface StoreWebApp {
  readonly id: string;
  readonly title: string;
  readonly shortTitle: string;
  /** Kept in the installed app's record; the Store shows an icon instead. */
  readonly emoji: string;
  readonly category: string;
  readonly description: string;
  readonly html: string;
}

const BASE_DARK_CSS = `*{box-sizing:border-box}body{margin:0;background:#0a0d16;color:#e4e4e7;font-family:system-ui,-apple-system,sans-serif;padding:16px}button{cursor:pointer;border:1px solid rgba(255,255,255,.15);background:rgba(255,255,255,.08);color:#fff;border-radius:10px;padding:6px 12px;font-size:12px}button:hover{background:rgba(255,255,255,.16)}input,textarea{background:#05070e;color:#f4f4f5;border:1px solid rgba(255,255,255,.15);border-radius:10px;padding:8px 10px;font-size:12px;outline:none}input:focus,textarea:focus{border-color:#22d3ee}`;

export const STORE_WEB_APPS: readonly StoreWebApp[] = [
  {
    id: "store-kanban",
    title: "Tableau Kanban",
    shortTitle: "Kanban",
    emoji: "🗂️",
    category: "Organisation",
    description: "Vos tâches en trois colonnes : à faire, en cours, terminé.",
    html: `<!doctype html><html><head><style>${BASE_DARK_CSS}.cols{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-top:12px}.col{background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.1);border-radius:14px;padding:10px;min-height:360px}.card{background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.1);border-radius:10px;padding:8px 10px;margin-top:8px;font-size:12px}.row{display:flex;gap:6px;margin-top:6px}</style></head><body>
<div style="display:flex;gap:8px;align-items:center"><input id="inp" placeholder="Nouvelle tâche…" style="flex:1"/><button id="add">Ajouter</button></div>
<div class="cols" id="board"></div>
<script>
const KEY='unkernelos:kanban:v1';
const COLS=[['todo','À faire'],['doing','En cours'],['done','Terminé']];
let tasks=JSON.parse(localStorage.getItem(KEY)||'null')||[
  {id:1,text:'Compiler le service Rust',col:'todo'},
  {id:2,text:'Écrire l\'évaluateur OCaml',col:'doing'},
  {id:3,text:'Tracer la courbe avec Matplotlib',col:'done'}
];
function save(){localStorage.setItem(KEY,JSON.stringify(tasks));render();}
function render(){
  const b=document.getElementById('board');b.innerHTML='';
  for(const [cid,label] of COLS){
    const div=document.createElement('div');div.className='col';
    const items=tasks.filter(t=>t.col===cid);
    div.innerHTML='<div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#a1a1aa">'+label+' ('+items.length+')</div>';
    for(const t of items){
      const c=document.createElement('div');c.className='card';
      c.innerHTML='<div>'+t.text.replace(/</g,'&lt;')+'</div><div class="row">'+(cid!=='todo'?'<button data-m="prev">←</button>':'')+(cid!=='done'?'<button data-m="next">→</button>':'')+'<button data-m="del" style="margin-left:auto;color:#fda4af">×</button></div>';
      c.onclick=(e)=>{const m=e.target.dataset.m;if(!m)return;const order=['todo','doing','done'];const i=order.indexOf(t.col);if(m==='prev')t.col=order[i-1];if(m==='next')t.col=order[i+1];if(m==='del')tasks=tasks.filter(x=>x.id!==t.id);save();};
      div.appendChild(c);
    }
    b.appendChild(div);
  }
}
document.getElementById('add').onclick=()=>{const v=document.getElementById('inp').value.trim();if(!v)return;tasks.unshift({id:Date.now(),text:v,col:'todo'});document.getElementById('inp').value='';save();};
document.getElementById('inp').onkeydown=(e)=>{if(e.key==='Enter')document.getElementById('add').click();};
render();
</script></body></html>`,
  },
  {
    id: "store-slides",
    title: "Présentation Markdown",
    shortTitle: "Diapos",
    emoji: "🎞️",
    category: "Création",
    description: "Écrivez vos diapos en Markdown, séparées par ---, et présentez aux flèches du clavier.",
    html: `<!doctype html><html><head><style>${BASE_DARK_CSS}.wrap{display:grid;grid-template-columns:1fr 1.4fr;gap:12px;height:calc(100vh - 32px)}textarea{width:100%;height:100%;font-family:ui-monospace,monospace;resize:none}.stage{display:flex;flex-direction:column;background:radial-gradient(circle at top right,#1e1b4b,#090d16);border:1px solid rgba(255,255,255,.14);border-radius:16px;padding:24px}.content{flex:1;display:flex;flex-direction:column;justify-content:center;gap:10px}h1{margin:0;font-size:28px;color:#edf1ef}p,li{font-size:15px;color:#d4d4d8;line-height:1.5}</style></head><body>
<div class="wrap"><textarea id="src"># unkernelOS
Un vrai Linux dans votre navigateur

---
# Trois idées
- Une diapo par bloc
- Un titre avec #
- Une liste avec des tirets

---
# À vous
Modifiez le texte à gauche.</textarea>
<div class="stage"><div class="content" id="out"></div><div style="display:flex;justify-content:space-between;align-items:center"><button id="prev">← Précédente</button><span id="idx" style="font-size:12px;color:#94a3b8"></span><button id="next">Suivante →</button></div></div></div>
<script>
let i=0;const src=document.getElementById('src'),out=document.getElementById('out'),idx=document.getElementById('idx');
function slides(){return src.value.split(/^---$/m).map(s=>s.trim()).filter(Boolean);}
function render(){const s=slides();i=Math.max(0,Math.min(i,s.length-1));const html=(s[i]||'').split('\\n').map(l=>{if(l.startsWith('# '))return '<h1>'+l.slice(2)+'</h1>';if(l.startsWith('- '))return '<li>'+l.slice(2)+'</li>';return '<p>'+l+'</p>';}).join('');out.innerHTML=html;idx.textContent=(i+1)+' / '+s.length;}
src.oninput=render;document.getElementById('prev').onclick=()=>{i--;render();};document.getElementById('next').onclick=()=>{i++;render();};
window.onkeydown=(e)=>{if(document.activeElement===src)return;if(e.key==='ArrowRight'){i++;render();}if(e.key==='ArrowLeft'){i--;render();}};render();
</script></body></html>`,
  },
  {
    id: "store-csv-viz",
    title: "Graphiques CSV",
    shortTitle: "CSV",
    emoji: "📊",
    category: "Données",
    description: "Collez des données CSV : minimum, maximum, moyenne et graphique en barres.",
    html: `<!doctype html><html><head><style>${BASE_DARK_CSS}textarea{width:100%;height:110px;font-family:ui-monospace,monospace}.bars{display:flex;align-items:flex-end;gap:8px;height:160px;padding:12px;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.1);border-radius:14px;margin-top:12px}.bar{flex:1;display:flex;flex-direction:column;align-items:center;gap:4px;height:100%;justify-content:flex-end}.fill{width:100%;border-radius:8px 8px 2px 2px;background:#5fb3c4}table{width:100%;border-collapse:collapse;margin-top:12px;font-size:12px}th,td{padding:6px 8px;border-bottom:1px solid rgba(255,255,255,.08);text-align:left}</style></head><body>
<textarea id="csv">langage,vitesse,sureté
Rust,99,98
OCaml,91,96
Bun,88,82
Python,74,85
SQLite,95,92</textarea>
<div id="stats" style="margin-top:8px;font-size:12px;color:#67e8f9"></div>
<div class="bars" id="bars"></div><div id="tbl"></div>
<script>
const ta=document.getElementById('csv');
function render(){
  const lines=ta.value.trim().split(/\\r?\\n/).map(l=>l.split(',').map(x=>x.trim()));
  if(lines.length<2)return;
  const hdr=lines[0],rows=lines.slice(1);
  const nums=rows.map(r=>parseFloat(r[1])).filter(n=>!isNaN(n));
  const max=Math.max(1,...nums),avg=(nums.reduce((a,b)=>a+b,0)/(nums.length||1)).toFixed(2);
  document.getElementById('stats').textContent='Lignes : '+rows.length+' · Colonne ['+hdr[1]+'] min : '+Math.min(...nums)+' · max : '+max+' · moyenne : '+avg;
  document.getElementById('bars').innerHTML=rows.map(r=>{const v=parseFloat(r[1])||0;const h=Math.max(4,Math.round((v/max)*100));return '<div class="bar"><div style="font-size:11px;color:#a1a1aa">'+v+'</div><div class="fill" style="height:'+h+'%"></div><div style="font-size:11px;color:#e4e4e7">'+r[0]+'</div></div>';}).join('');
  document.getElementById('tbl').innerHTML='<table><thead><tr>'+hdr.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
}
ta.oninput=render;render();
</script></body></html>`,
  },
  {
    id: "store-diff-viewer",
    title: "Comparer deux textes",
    shortTitle: "Comparer",
    emoji: "⚖️",
    category: "Développement",
    description: "Deux textes côte à côte, lignes ajoutées et retirées en couleur.",
    html: `<!doctype html><html><head><style>${BASE_DARK_CSS}.grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}textarea{width:100%;height:150px;font-family:ui-monospace,monospace}.out{margin-top:12px;background:#05070e;border:1px solid rgba(255,255,255,.1);border-radius:12px;padding:10px;font-family:ui-monospace,monospace;font-size:12px;max-height:260px;overflow:auto}.add{background:rgba(16,185,129,.18);color:#6ee7b7}.del{background:rgba(244,63,94,.18);color:#fda4af}.eq{color:#a1a1aa}</style></head><body>
<div class="grid"><textarea id="a">fn main() {
    println!("v1");
    let x = 41;
}</textarea><textarea id="b">fn main() {
    println!("v2 — unkernelOS");
    let x = 42;
    println!("{x}");
}</textarea></div><div class="out" id="out"></div>
<script>
const a=document.getElementById('a'),b=document.getElementById('b'),out=document.getElementById('out');
function render(){
  const la=a.value.split('\\n'),lb=b.value.split('\\n'),n=Math.max(la.length,lb.length);let html='';
  for(let i=0;i<n;i++){
    if(la[i]===lb[i])html+='<div class="eq">  '+(la[i]||'').replace(/</g,'&lt;')+'</div>';
    else{if(la[i]!==undefined)html+='<div class="del">- '+la[i].replace(/</g,'&lt;')+'</div>';if(lb[i]!==undefined)html+='<div class="add">+ '+lb[i].replace(/</g,'&lt;')+'</div>';}
  }
  out.innerHTML=html;
}
a.oninput=b.oninput=render;render();
</script></body></html>`,
  },
  {
    id: "store-regex-lab",
    title: "Expressions régulières",
    shortTitle: "Regex",
    emoji: "🔍",
    category: "Développement",
    description: "Essayez une expression : correspondances surlignées et groupes capturés.",
    html: `<!doctype html><html><head><style>${BASE_DARK_CSS}mark{background:rgba(34,211,238,.32);color:#fff;border-radius:4px;padding:0 2px}.box{background:#05070e;border:1px solid rgba(255,255,255,.12);border-radius:12px;padding:12px;margin-top:10px;font-family:ui-monospace,monospace;font-size:12px;white-space:pre-wrap}</style></head><body>
<div style="display:flex;gap:8px"><input id="pat" value="([a-z]+):(\\d+)" style="flex:1;font-family:ui-monospace,monospace"/><input id="flg" value="g" style="width:64px;font-family:ui-monospace,monospace"/></div>
<textarea id="txt" style="width:100%;height:110px;margin-top:10px;font-family:ui-monospace,monospace">services: rust:8080, bun:3000, python:8000, ocaml:9000</textarea>
<div class="box" id="hi"></div><div class="box" id="grp" style="color:#a5f3fc"></div>
<script>
const pat=document.getElementById('pat'),flg=document.getElementById('flg'),txt=document.getElementById('txt'),hi=document.getElementById('hi'),grp=document.getElementById('grp');
function run(){try{const r=new RegExp(pat.value,flg.value);const s=txt.value;hi.innerHTML=s.replace(r,m=>'<mark>'+m.replace(/</g,'&lt;')+'</mark>');const all=[...s.matchAll(new RegExp(pat.value,flg.value.includes('g')?flg.value:flg.value+'g'))];grp.textContent=all.length+' correspondance(s)\\n'+all.map((m,i)=>'#'+(i+1)+' '+JSON.stringify(Array.from(m))).join('\\n');}catch(e){grp.textContent='Erreur : '+e.message;}}
pat.oninput=flg.oninput=txt.oninput=run;run();
</script></body></html>`,
  },
];
