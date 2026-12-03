// GH-1146, docs/spec.md "Inline visualizations": the component kit of visualize fences, written into the frame shell (packages/daemon/src/visualize.ts) and into the standalone page of the Download button (packages/web/src/visualize-block.tsx).
// PUBLIC CONTRACT: old transcripts re-render with the current kit. Class names, element names, attributes and variant words are add-only: never rename or remove.
// Every CSS rule sits under :where() (specificity 0), so the fence's own CSS always wins. No eval / new Function (the frame CSP has no unsafe-eval); neither string may contain a closing script or style tag (the shell embeds them in its own script).
// Not exported from the package index on purpose: it stays out of the web entry chunk (subpath "@claude-ui/protocol/visualize-kit").

/** Kit CSS, written after VISUALIZE_FIT inside the frame's style tag. */
export const VISUALIZE_KIT_CSS = `:where(.v-cards){display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px}
:where(.v-card){background:var(--card);color:var(--card-foreground);border:1px solid var(--border);border-radius:calc(var(--radius,6px) + 4px);padding:14px 16px}
:where(.v-card.ok,.v-card.warn,.v-card.bad,.v-card.info){background:linear-gradient(180deg,color-mix(in oklab,var(--v) 9%,var(--card)),var(--card) 70%);border-color:color-mix(in oklab,var(--v) 30%,var(--border))}
:where(.v-card h4){margin:0 0 10px;font-size:11px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--muted-foreground)}
:where(:where(.v-card.ok,.v-card.warn,.v-card.bad,.v-card.info) h4){color:var(--v)}
:where(.v-card ul){margin:0;padding-left:18px;display:grid;gap:5px}
:where(:where(.v-card.ok,.v-card.bad) ul){list-style:none;padding-left:0}
:where(:where(.v-card.ok,.v-card.bad) li){display:flex;gap:8px;align-items:baseline}
:where(:where(.v-card.ok,.v-card.bad) li)::before{flex:none;width:1em;font-weight:700}
:where(:where(.v-card.ok) li)::before{content:"✓";color:var(--success)}
:where(:where(.v-card.bad) li)::before{content:"✕";color:var(--destructive)}
:where(.v-callout){--v:var(--info);border:1px solid color-mix(in oklab,var(--v) 30%,transparent);background:color-mix(in oklab,var(--v) 8%,var(--background));padding:10px 14px;border-radius:calc(var(--radius,6px) + 2px);display:flex;gap:10px;align-items:baseline}
:where(.v-callout)::before{content:"i";flex:none;width:18px;height:18px;line-height:18px;text-align:center;border-radius:50%;font-size:11px;font-weight:700;background:var(--v);color:var(--background);transform:translateY(3px)}
:where(.v-callout.warn)::before{content:"!"}:where(.v-callout.bad)::before{content:"✕"}:where(.v-callout.ok)::before{content:"✓"}
:where(.v-badge){--v:var(--muted-foreground);display:inline-flex;align-items:center;gap:5px;padding:0 8px;border-radius:999px;font-size:11.5px;font-weight:500;line-height:20px;color:var(--v);background:color-mix(in oklab,var(--v) 13%,transparent)}
:where(.v-badge)::before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor}
:where(ul.v-list){list-style:none;margin:0;padding:0;display:grid;gap:7px}
:where(ul.v-list>li){display:flex;gap:9px;align-items:baseline}
:where(ul.v-list>li)::before{flex:none;width:16px;height:16px;line-height:16px;text-align:center;border-radius:50%;font-size:10px;font-weight:700;transform:translateY(2px)}
:where(ul.v-list>li.done)::before{content:"✓";background:var(--success);color:var(--background)}
:where(ul.v-list>li.done){color:var(--muted-foreground)}
:where(ul.v-list>li.open)::before{content:"";box-shadow:inset 0 0 0 1.5px var(--muted-foreground)}
:where(ul.v-list>li.blocked)::before{content:"!";background:var(--destructive);color:var(--background)}
:where(dl.v-list){display:grid;grid-template-columns:auto 1fr;gap:7px 16px;margin:0}
:where(dl.v-list dt){color:var(--muted-foreground)}
:where(dl.v-list dd){margin:0;font-weight:500;overflow-wrap:anywhere}
:where(.v-table,.v-matrix){border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}
:where(:where(.v-table,.v-matrix) :where(th,td)){padding:8px 10px;border-bottom:1px solid var(--border);text-align:left}
:where(:where(.v-table,.v-matrix) tr:last-child td){border-bottom:0}
:where(:where(.v-table,.v-matrix) th){font-size:10.5px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--muted-foreground)}
:where(:where(.v-table) tbody tr:hover),:where(:where(.v-table) tr:hover td){background:var(--accent)}
:where(:where(.v-table) :where(.n)){text-align:right}
:where(:where(.v-matrix) :where(td,th):not(:first-child)){text-align:center;width:22%}
:where(:where(.v-matrix) td:first-child){font-weight:500}
:where(.v-m){display:inline-block;width:18px;height:18px;border-radius:50%;vertical-align:middle;position:relative}
:where(.v-m.yes){background:var(--success)}
:where(.v-m.yes)::after{content:"";position:absolute;left:6px;top:3px;width:4px;height:8px;border:solid var(--background);border-width:0 2px 2px 0;transform:rotate(45deg)}
:where(.v-m.part){box-shadow:inset 0 0 0 2px var(--warning);background:linear-gradient(90deg,var(--warning) 50%,transparent 50%)}
:where(.v-m.no){box-shadow:inset 0 0 0 1.5px var(--border)}
:where(.v-m.no)::after{content:"";position:absolute;left:5px;right:5px;top:8px;height:2px;background:var(--muted-foreground);opacity:.6}
:where(.v-stat){display:grid;gap:4px;align-content:start;background:var(--card);color:var(--card-foreground);border:1px solid var(--border);border-radius:calc(var(--radius,6px) + 4px);padding:14px 16px}
:where(:where(.v-stat)>span){order:-1;color:var(--muted-foreground);font-size:11px;font-weight:600;letter-spacing:.06em;text-transform:uppercase}
:where(:where(.v-stat)>b){font-size:26px;font-weight:600;letter-spacing:-.02em;line-height:1.1;font-variant-numeric:tabular-nums}
:where(:where(.v-stat)>i){justify-self:start;font-style:normal;font-size:11.5px;font-weight:500;padding:1px 7px;border-radius:999px;color:var(--v,var(--muted-foreground));background:color-mix(in oklab,var(--v,var(--muted-foreground)) 13%,transparent)}
:where(.v-progress){--v:var(--chart-1);-webkit-appearance:none;appearance:none;display:block;width:100%;height:6px;border:0;border-radius:999px;background:color-mix(in oklab,var(--foreground) 9%,transparent);overflow:hidden}
:where(.v-progress)::-webkit-progress-bar{background:transparent}
:where(.v-progress)::-webkit-progress-value{background:var(--v);border-radius:999px}
:where(.v-progress)::-moz-progress-bar{background:var(--v);border-radius:999px}
:where(ol.v-steps){list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;row-gap:14px;overflow:hidden}
:where(ol.v-steps>li){flex:1 1 84px;position:relative;padding-top:30px;text-align:center;font-size:12px;font-weight:500}
:where(ol.v-steps>li)::before{content:"";position:absolute;top:0;left:50%;transform:translateX(-50%);width:22px;height:22px;line-height:22px;border-radius:50%;font-size:11px;font-weight:700;box-shadow:inset 0 0 0 1.5px var(--border);background:var(--background);color:var(--muted-foreground);z-index:1}
:where(ol.v-steps>li)::after{content:"";position:absolute;top:10px;left:calc(50% + 16px);right:calc(-50% + 16px);height:2px;border-radius:2px;background:var(--border)}
:where(ol.v-steps>li:last-child)::after{display:none}
:where(ol.v-steps>li.done)::before{content:"✓";background:var(--success);box-shadow:none;color:var(--background)}
:where(ol.v-steps>li.done)::after{background:var(--success)}
:where(ol.v-steps>li.run)::before{box-sizing:border-box;box-shadow:none;border:2px solid color-mix(in oklab,var(--info) 25%,transparent);border-top-color:var(--info);background:radial-gradient(circle,var(--info) 0 3.5px,transparent 4px)}
@media (prefers-reduced-motion:no-preference){:where(ol.v-steps>li.run)::before{animation:v-spin 1s linear infinite}}
@keyframes v-spin{from{transform:translateX(-50%) rotate(0deg)}to{transform:translateX(-50%) rotate(360deg)}}
:where(ol.v-steps>li.run){color:var(--info)}
:where(ol.v-steps>li.fail)::before{content:"✕";background:var(--destructive);box-shadow:none;color:var(--background)}
:where(ol.v-steps>li.skip){color:var(--muted-foreground);font-weight:400}
:where(ol.v-steps small){display:block;font-weight:400;font-size:11px;color:var(--muted-foreground);font-variant-numeric:tabular-nums}
:where(v-bars,v-line,v-donut,v-diff){display:block;position:relative}
:where(:where(v-bars,v-line,v-donut,v-diff):not(:defined)){display:none}
:where(.v-tip){position:absolute;z-index:2;pointer-events:none;background:var(--card);color:var(--card-foreground);border:1px solid var(--border);border-radius:8px;padding:6px 10px;font-size:12px;white-space:nowrap;box-shadow:0 6px 20px color-mix(in oklab,var(--foreground) 30%,transparent);display:grid;gap:2px;font-variant-numeric:tabular-nums}
:where(.v-tip[hidden]){display:none}
:where(.v-tip b){font-weight:600}
:where(.v-sw){display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px}
:where(.v-legend){display:flex;flex-wrap:wrap;gap:4px 16px;font-size:12px;color:var(--muted-foreground)}
:where(.v-legend b){color:var(--foreground);font-weight:600;font-variant-numeric:tabular-nums;margin-left:4px}
:where(.v-error){border:1px dashed var(--destructive);color:var(--destructive);background:color-mix(in oklab,var(--destructive) 6%,transparent);padding:8px 10px;border-radius:8px;white-space:pre-wrap;font:12px/1.5 ui-monospace,Consolas,monospace;margin:0}
:where(.v-ax){fill:var(--muted-foreground);font-size:11px;font-variant-numeric:tabular-nums}
:where(.v-val){fill:var(--foreground);font-size:11px;font-weight:600;font-variant-numeric:tabular-nums}
:where(.v-grid){stroke:color-mix(in oklab,var(--foreground) 9%,transparent);stroke-dasharray:2 4}
:where(.v-base){stroke:color-mix(in oklab,var(--foreground) 18%,transparent)}
:where(.v-ln){fill:none;stroke-width:2.25;stroke-linejoin:round;stroke-linecap:round}
:where(.v-guide){stroke:color-mix(in oklab,var(--foreground) 30%,transparent)}
:where(v-bars:hover .v-bar:not(:hover)),:where(v-donut:hover .v-seg:not(:hover)),:where(v-bars:focus-within .v-bar:not(:focus)),:where(v-donut:focus-within .v-seg:not(:focus)){opacity:.4}
@media (prefers-reduced-motion:no-preference){:where(.v-bar),:where(.v-seg),:where(.v-lg){transition:opacity .15s}}
:where(.v-bar:focus),:where(.v-seg:focus){outline:none}
:where(.v-bar:focus-visible){stroke:var(--ring);stroke-width:2}
:where(.v-seg:focus-visible){stroke-width:16}
:where(v-line svg:focus){outline:none}:where(v-line svg:focus-visible){outline:2px solid var(--ring);outline-offset:2px;border-radius:4px}
:where(.v-lg){all:unset;cursor:pointer;display:inline-flex;align-items:center;min-height:24px;padding:0 2px;border-radius:4px}
:where(.v-lg[aria-pressed=false]){opacity:.45;text-decoration:line-through}
:where(.v-lg:focus-visible){outline:2px solid var(--ring)}
:where(.v-sr){position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
:where(.v-hrow){display:grid;grid-template-columns:1fr auto;gap:3px 12px;font-size:12px;padding:5px 0}
:where(.v-hrow span){overflow-wrap:anywhere}
:where(.v-hrow b){font-weight:600;font-variant-numeric:tabular-nums}
:where(.v-hrow .v-track){grid-column:1/-1;height:6px;border-radius:999px;background:color-mix(in oklab,var(--foreground) 8%,transparent);overflow:hidden}
:where(.v-hrow .v-track i){display:block;height:100%;border-radius:999px}
:where(.v-diff){font:12px/1.6 ui-monospace,Consolas,monospace;border:1px solid var(--border);border-radius:calc(var(--radius,6px) + 4px);overflow:hidden;background:var(--card)}
:where(.v-diff .f){font:600 12px var(--font-sans,sans-serif);padding:8px 12px;border-bottom:1px solid var(--border);display:flex;gap:10px;align-items:center}
:where(.v-diff .f em){font-style:normal;font-weight:500;font-size:11px}
:where(.v-diff .f .a){color:var(--success)}:where(.v-diff .f .d){color:var(--destructive)}
:where(.v-diff .rows){overflow-x:auto}
:where(.v-diff .r){display:flex;min-width:max-content}
:where(.v-diff .ln){width:3em;flex:none;text-align:right;padding-right:8px;color:var(--muted-foreground);user-select:none}
:where(.v-diff .c){white-space:pre;padding:0 12px 0 4px}
:where(.v-diff .add){background:color-mix(in oklab,var(--success) 12%,transparent)}
:where(.v-diff .add .c)::before{content:"+";color:var(--success)}
:where(.v-diff .del){background:color-mix(in oklab,var(--destructive) 12%,transparent)}
:where(.v-diff .del .c)::before{content:"−";color:var(--destructive)}
:where(.v-diff .ctx .c)::before{content:" "}
:where(.v-diff .hunk){color:var(--info);background:color-mix(in oklab,var(--info) 7%,transparent)}
/* variants last: same specificity (0) as the component defaults of --v, so they must come after them */
:where(:where(.v-card,.v-callout,.v-badge,.v-progress,.v-stat>i).ok){--v:var(--success)}
:where(:where(.v-card,.v-callout,.v-badge,.v-progress,.v-stat>i).warn){--v:var(--warning)}
:where(:where(.v-card,.v-callout,.v-badge,.v-progress,.v-stat>i).bad){--v:var(--destructive)}
:where(:where(.v-card,.v-callout,.v-badge,.v-progress,.v-stat>i).info){--v:var(--info)}`;

/** Kit JS: static-block helpers and the v-bars, v-line, v-donut, v-diff custom elements. Runs after the shell's INNER script, so `themechange` exists. */
export const VISUALIZE_KIT_JS = `(function(){
const V=n=>\`var(--\${n})\`;
const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const trunc=(s,n)=>{n=Math.max(3,Math.floor(n));return s.length>n?s.slice(0,n-1)+"…":s};
const fmt=(n,u)=>{const a=Math.abs(n);return(a>=1e6?+(n/1e6).toFixed(1)+"M":a>=1e5?+(n/1e3).toFixed(0)+"k":(+(+n).toFixed(2)).toLocaleString())+(u||"")};
function nice(max){if(!(max>0))max=1;const raw=max/3,p=10**Math.floor(Math.log10(raw)),m=raw/p,st=(m<=1?1:m<=2?2:m<=2.5?2.5:m<=5?5:10)*p,o=[];for(let v=0;;v+=st){o.push(+v.toPrecision(10));if(v>=max-1e-9)break}return o}
function palette(el,dflt){const c=(el.getAttribute("colors")||"").split(",").map(s=>s.trim()).filter(s=>/^[a-z0-9-]+$/.test(s));return i=>c.length?V(c[i%c.length]):dflt(i)}
const series=i=>V("chart-"+(i%8+1));
const CH=6.6;let uid=0;
const sw=c=>\`<i class="v-sw" style="background:\${c}"></i>\`;
// monotone cubic path (no overshoot)
function smooth(P){if(P.length<3)return P.map((p,i)=>(i?"L":"M")+p[0].toFixed(1)+","+p[1].toFixed(1)).join("");
  const n=P.length,d=[],m=[],t=[];for(let i=0;i<n-1;i++){d[i]=P[i+1][0]-P[i][0];m[i]=(P[i+1][1]-P[i][1])/d[i]}
  t[0]=m[0];t[n-1]=m[n-2];for(let i=1;i<n-1;i++)t[i]=m[i-1]*m[i]<=0?0:3*(d[i-1]+d[i])/((2*d[i]+d[i-1])/m[i-1]+(d[i]+2*d[i-1])/m[i]);
  let s="M"+P[0][0].toFixed(1)+","+P[0][1].toFixed(1);for(let i=0;i<n-1;i++){const h=d[i]/3;s+=\`C\${(P[i][0]+h).toFixed(1)},\${(P[i][1]+t[i]*h).toFixed(1)} \${(P[i+1][0]-h).toFixed(1)},\${(P[i+1][1]-t[i+1]*h).toFixed(1)} \${P[i+1][0].toFixed(1)},\${P[i+1][1].toFixed(1)}\`}return s}

class Base extends HTMLElement{
  connectedCallback(){if(this._on)return;this._on=1;const go=()=>this._start();document.readyState==="loading"?addEventListener("DOMContentLoaded",go,{once:true}):go()}
  _start(){
    const s=this.querySelector("script"),raw=s?s.textContent:this.textContent;this.textContent="";
    try{this.d=this.parse(raw)}catch(e){const p=document.createElement("pre");p.className="v-error";p.textContent="<"+this.localName+"> "+e.message+"\\n"+raw.trim();this.append(p);return}
    this.box=document.createElement("div");this.tip=document.createElement("div");this.tip.className="v-tip";this.tip.hidden=true;this.append(this.box,this.tip);
    this.w=0;const fit=()=>{const w=Math.round(this.box.clientWidth);if(w&&w!==this.w){this.w=w;this.draw()}};typeof ResizeObserver==="function"?new ResizeObserver(fit).observe(this):(addEventListener("resize",fit),fit());
    addEventListener("themechange",()=>this.w&&this.draw());
    this.addEventListener("pointerleave",()=>this.hide());
    this.addEventListener("focusout",e=>{if(!this.contains(e.relatedTarget))this.hide()});
  }
  hide(){if(this.tip){this.tip.hidden=true;this.leave&&this.leave()}}
  // same detail on hover, tap and keyboard focus
  hook(el,html){const f=ev=>this.show(html(),...this.pos(ev));el.onpointermove=f;el.onpointerdown=f;el.onfocus=()=>{const r=el.getBoundingClientRect(),h=this.getBoundingClientRect();this.show(html(),r.left-h.left+r.width/2,r.top-h.top)}}
  // hidden data table for screen readers
  sr(head,rows){return\`<table class="v-sr"><tr>\${head.map(h=>\`<th>\${esc(h)}</th>\`).join("")}</tr>\${rows.map(r=>\`<tr>\${r.map(c=>\`<td>\${esc(c)}</td>\`).join("")}</tr>\`).join("")}</table>\`}
  parse(t){const d=JSON.parse(t);if(!d||typeof d!=="object")throw Error("expected a JSON object");return d}
  entries(d){const e=Object.entries(d);if(!e.length)throw Error("no values");for(const[k,v]of e)if(typeof v!=="number")throw Error(\`"\${k}" is not a number\`);return e}
  show(html,x,y){const t=this.tip;t.innerHTML=html;t.hidden=false;const tw=t.offsetWidth;let l=x+14;if(l+tw>this.clientWidth)l=Math.max(0,x-tw-14);t.style.left=l+"px";t.style.top=Math.max(0,y-14)+"px"}
  pos(e){const r=this.getBoundingClientRect();return[e.clientX-r.left,e.clientY-r.top]}
  get unit(){return this.getAttribute("unit")||""}
}

class Bars extends Base{
  parse(t){return this.entries(super.parse(t))}
  draw(){
    let e=this.d.slice();if(this.hasAttribute("sort"))e.sort((a,b)=>b[1]-a[1]);
    const W=this.w,u=this.unit,col=palette(this,()=>V("chart-1")),max=Math.max(0,...e.map(x=>x[1]));
    if(this.hasAttribute("horizontal")){
      this.box.innerHTML=e.map(([k,v],i)=>\`<div class="v-hrow" title="\${esc(k)}"><span>\${esc(k)}</span><b>\${esc(fmt(v,u))}</b><div class="v-track"><i style="width:\${max?Math.max(1.5,v/max*100):0}%;background:\${col(i)}"></i></div></div>\`).join("");
      return;
    }
    const tk=nice(max),top=tk[tk.length-1],pl=Math.max(...tk.map(t=>fmt(t,u).length))*CH+12,pt=18,pb=24,H=180,ih=H-pt-pb,y=v=>pt+ih-v/top*ih,slot=(W-pl)/e.length,bw=Math.min(40,slot*.56);let s="";
    tk.forEach((t,i)=>{s+=\`<line x1="\${pl}" x2="\${W}" y1="\${y(t)}" y2="\${y(t)}" class="\${i?"v-grid":"v-base"}"/><text x="\${pl-8}" y="\${y(t)+4}" text-anchor="end" class="v-ax">\${esc(t?fmt(t,u):"0")}</text>\`});
    e.forEach(([k,v],i)=>{const cx=pl+slot*(i+.5),x=cx-bw/2,h=Math.max(0,y(0)-y(v)),r=Math.min(5,h,bw/2);
      s+=\`<path class="v-bar" data-i="\${i}" tabindex="0" role="img" aria-label="\${esc(k)}: \${esc(fmt(v,u))}" style="fill:\${col(i)}" d="M\${x},\${y(0)}V\${y(v)+r}Q\${x},\${y(v)} \${x+r},\${y(v)}H\${x+bw-r}Q\${x+bw},\${y(v)} \${x+bw},\${y(v)+r}V\${y(0)}Z"/>\`+
      \`<text x="\${cx}" y="\${y(v)-6}" text-anchor="middle" class="v-val">\${esc(fmt(v,u))}</text><text x="\${cx}" y="\${H-6}" text-anchor="middle" class="v-ax">\${esc(trunc(k,slot/CH))}</text>\`});
    this.box.innerHTML=\`<svg width="\${W}" height="\${H}" viewBox="0 0 \${W} \${H}" role="group" aria-label="Bar chart, \${e.length} bars">\${s}</svg>\`;
    this.box.querySelectorAll(".v-bar").forEach(r=>{const i=+r.dataset.i,[k,v]=e[i];this.hook(r,()=>\`<span>\${sw(col(i))}\${esc(k)}</span><b>\${esc(fmt(v,u))}</b>\`)});
  }
}

class Line extends Base{
  parse(t){const d=super.parse(t);if(!Array.isArray(d.x))throw Error('needs an "x" array');const ss=Object.entries(d).filter(([k])=>k!=="x");if(!ss.length)throw Error("no series");for(const[k,v]of ss)if(!Array.isArray(v)||v.length!==d.x.length||v.some(n=>typeof n!=="number"))throw Error(\`"\${k}" must be \${d.x.length} numbers\`);return{x:d.x.map(String),ss}}
  draw(){
    const{x}=this.d,all=this.d.ss,W=this.w,u=this.unit,colAll=palette(this,series),n=x.length,id="vl"+(++uid);
    this.off=this.off||new Set();
    const vis=all.map((s,j)=>[s,j]).filter(([[k]])=>!this.off.has(k)),ss=vis.map(v=>v[0]),col=j=>colAll(vis[j][1]);
    const max=Math.max(1e-9,...ss.flatMap(s=>s[1])),tk=nice(max*1.08),top=tk[tk.length-1];
    const pl=Math.max(...tk.map(t=>fmt(t,u).length))*CH+12,pr=8,pt=10,pb=24,H=180,ih=H-pt-pb,X=i=>pl+(n>1?i*(W-pl-pr)/(n-1):(W-pl-pr)/2),Y=v=>pt+ih-v/top*ih;
    const every=Math.max(1,Math.ceil(n/Math.max(1,Math.floor((W-pl)/56))));let s="<defs>";
    ss.forEach((_,j)=>{s+=\`<linearGradient id="\${id}g\${j}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:\${col(j)};stop-opacity:.28"/><stop offset="1" style="stop-color:\${col(j)};stop-opacity:0"/></linearGradient>\`});s+="</defs>";
    tk.forEach((t,i)=>{s+=\`<line x1="\${pl}" x2="\${W-pr}" y1="\${Y(t)}" y2="\${Y(t)}" class="\${i?"v-grid":"v-base"}"/><text x="\${pl-8}" y="\${Y(t)+4}" text-anchor="end" class="v-ax">\${esc(t?fmt(t,u):"0")}</text>\`});
    x.forEach((l,i)=>{if(i%every===0)s+=\`<text x="\${X(i)}" y="\${H-6}" text-anchor="\${i===0?"start":i===n-1?"end":"middle"}" class="v-ax">\${esc(trunc(l,8))}</text>\`});
    ss.forEach(([,v],j)=>{const d=smooth(v.map((y,i)=>[X(i),Y(y)]));
      s+=\`<path d="\${d}L\${X(n-1)},\${Y(0)}L\${X(0)},\${Y(0)}Z" fill="url(#\${id}g\${j})"/><path class="v-ln" style="stroke:\${col(j)}" d="\${d}"/><circle cx="\${X(n-1)}" cy="\${Y(v[n-1])}" r="3.5" style="fill:\${col(j)};stroke:var(--background);stroke-width:2"/>\`});
    s+=\`<line class="v-guide" y1="\${pt}" y2="\${pt+ih}" visibility="hidden"/>\`+ss.map((_,j)=>\`<circle class="v-dot" r="4.5" visibility="hidden" style="fill:\${col(j)};stroke:var(--background);stroke-width:2"/>\`).join("");
    s+=\`<rect class="v-hit" x="\${pl}" y="0" width="\${W-pl}" height="\${H}" fill="transparent"/>\`;
    const leg=\`<div class="v-legend" style="margin-bottom:6px">\${all.map(([k,v],j)=>\`<button type="button" class="v-lg" aria-pressed="\${!this.off.has(k)}" data-k="\${esc(k)}">\${sw(colAll(j))}\${esc(k)}<b>\${esc(fmt(v[n-1],u))}</b></button>\`).join("")}</div>\`;
    const sum=\`Line chart, \${all.length} series over \${n} points. Use left and right arrow keys to step through values.\`;
    this.box.innerHTML=leg+\`<svg width="\${W}" height="\${H}" viewBox="0 0 \${W} \${H}" tabindex="0" role="group" aria-label="\${esc(sum)}">\${s}</svg>\`+this.sr(["", ...all.map(a=>a[0])],x.map((l,i)=>[l,...all.map(a=>fmt(a[1][i],u))]));
    const svg=this.box.querySelector("svg"),g=svg.querySelector(".v-guide"),dots=svg.querySelectorAll(".v-dot");
    const at=(i,mx,my)=>{this.idx=i;g.setAttribute("x1",X(i));g.setAttribute("x2",X(i));g.setAttribute("visibility","visible");
      dots.forEach((d,j)=>{d.setAttribute("cx",X(i));d.setAttribute("cy",Y(ss[j][1][i]));d.setAttribute("visibility","visible")});
      this.show(\`<b>\${esc(x[i])}</b>\`+ss.map(([k,v],j)=>\`<span>\${sw(col(j))}\${esc(k)} <b>\${esc(fmt(v[i],u))}</b></span>\`).join(""),mx,my)};
    const near=ev=>{const r=svg.getBoundingClientRect();return Math.max(0,Math.min(n-1,Math.round((ev.clientX-r.left-pl)/((W-pl-pr)/Math.max(1,n-1)))))};
    const hit=svg.querySelector(".v-hit"),pv=ev=>{const[mx,my]=this.pos(ev);at(near(ev),mx,my)};hit.onpointermove=pv;hit.onpointerdown=pv;
    const atKey=i=>{const sb=svg.getBoundingClientRect(),h=this.getBoundingClientRect();at(i,sb.left-h.left+X(i),sb.top-h.top+pt+ih/3)};
    if(ss.length){svg.onfocus=()=>atKey(this.idx??n-1);
      svg.onkeydown=ev=>{const d={ArrowLeft:-1,ArrowRight:1,Home:-n,End:n}[ev.key];if(d==null)return;ev.preventDefault();atKey(Math.max(0,Math.min(n-1,(this.idx??n-1)+d)))}}
    this.leave=()=>{g.setAttribute("visibility","hidden");dots.forEach(d=>d.setAttribute("visibility","hidden"))};
    this.box.querySelectorAll(".v-lg").forEach(b=>b.onclick=()=>{const k=b.dataset.k;this.off.has(k)?this.off.delete(k):(this.off.size<all.length-1&&this.off.add(k));this.draw();[...this.box.querySelectorAll(".v-lg")].find(x=>x.dataset.k===k)?.focus()});
  }
}

class Donut extends Base{
  parse(t){const e=this.entries(super.parse(t));if(e.some(x=>x[1]<0))throw Error("values must be ≥ 0");return e}
  draw(){
    const e=this.d,u=this.unit,col=palette(this,series),tot=e.reduce((a,x)=>a+x[1],0)||1,S=Math.min(136,this.w),c=S/2,r=c-9,C=2*Math.PI*r;let acc=0,s="";
    s+=\`<circle cx="\${c}" cy="\${c}" r="\${r}" fill="none" stroke-width="12" style="stroke:color-mix(in oklab,var(--foreground) 7%,transparent)"/>\`;
    e.forEach(([k,v],i)=>{const len=v/tot*C,gap=e.length>1&&len>4?2.5:0;if(len>0)s+=\`<circle class="v-seg" data-i="\${i}" tabindex="0" role="img" aria-label="\${esc(k)}: \${esc(fmt(v,u))}, \${(v/tot*100).toFixed(1)}%" cx="\${c}" cy="\${c}" r="\${r}" fill="none" stroke-width="12" style="stroke:\${col(i)}" stroke-dasharray="\${Math.max(.8,len-gap)} \${C}" stroke-dashoffset="\${-acc}" transform="rotate(-90 \${c} \${c})"/>\`;acc+=len});
    const lab=this.getAttribute("label")||"";
    s+=\`<text x="\${c}" y="\${c+(lab?3:8)}" text-anchor="middle" style="fill:var(--foreground);font-size:22px;font-weight:600;letter-spacing:-.02em">\${esc(fmt(tot,u))}</text>\`+(lab?\`<text x="\${c}" y="\${c+20}" text-anchor="middle" class="v-ax">\${esc(trunc(lab,(r*1.3)/CH))}</text>\`:"");
    this.box.innerHTML=\`<div style="display:flex;flex-wrap:wrap;gap:12px 22px;align-items:center"><svg width="\${S}" height="\${S}" viewBox="0 0 \${S} \${S}" role="group" aria-label="Donut chart, total \${esc(fmt(tot,u))} \${esc(lab)}">\${s}</svg><div style="display:grid;grid-template-columns:auto auto auto;gap:6px 12px;font-size:12px;align-items:center;font-variant-numeric:tabular-nums">\${e.map(([k,v],i)=>\`<span>\${sw(col(i))}\${esc(k)}</span><b style="text-align:right;font-weight:600">\${esc(fmt(v,u))}</b><span style="text-align:right;color:var(--muted-foreground)">\${(v/tot*100).toFixed(v/tot<.01?1:0)}%</span>\`).join("")}</div></div>\`;
    this.box.querySelectorAll(".v-seg").forEach(el=>{const i=+el.dataset.i,[k,v]=e[i];this.hook(el,()=>\`<span>\${sw(col(i))}\${esc(k)}</span><b>\${esc(fmt(v,u))} · \${(v/tot*100).toFixed(1)}%</b>\`)});
  }
}

class Diff extends Base{
  parse(t){const s=t.replace(/^\\s*\\n/,"").replace(/\\s+$/,"");if(!s)throw Error("empty diff");return s}
  draw(){
    let o=0,n=0,a=0,dl=0,h="";
    for(const l of this.d.split("\\n")){
      if(/^(---|\\+\\+\\+|diff |index )/.test(l))continue;
      const m=/^@@ -(\\d+)(?:,\\d+)? \\+(\\d+)(?:,\\d+)? @@(.*)/.exec(l);
      if(m){o=+m[1];n=+m[2];h+=\`<div class="r hunk"><span class="ln">…</span><span class="ln"></span><span class="c">\${esc(l)}</span></div>\`;continue}
      const k=l[0]==="+"?"add":l[0]==="-"?"del":"ctx",x=k==="add"?"":o++,y=k==="del"?"":n++;k==="add"&&a++;k==="del"&&dl++;
      h+=\`<div class="r \${k}"><span class="ln">\${x}</span><span class="ln">\${y}</span><span class="c">\${esc(l.slice(1))}</span></div>\`;
    }
    const f=this.getAttribute("file");
    this.box.innerHTML=\`<div class="v-diff">\${f?\`<div class="f"><span>\${esc(f)}</span><em class="a">+\${a}</em><em class="d">−\${dl}</em></div>\`:""}<div class="rows">\${h}</div></div>\`;
  }
}

const M={yes:"yes",no:"no",part:"part"};
function matrix(){document.querySelectorAll("table.v-matrix td:not([data-v])").forEach(td=>{td.dataset.v=1;const t=td.textContent.trim().toLowerCase();if(M[t]){td.innerHTML=\`<span class="v-m \${t}" role="img" aria-label="\${t}"></span>\`}})}
let q=0;new MutationObserver(()=>{if(!q){q=1;queueMicrotask(()=>{q=0;matrix()})}}).observe(document.documentElement,{childList:true,subtree:true});
addEventListener("DOMContentLoaded",matrix);

[["v-bars",Bars],["v-line",Line],["v-donut",Donut],["v-diff",Diff]].forEach(([n,c])=>{if(!customElements.get(n))customElements.define(n,c)});
})();
`;

/** The public names of the kit, for the drift and add-only tests (not used at runtime). */
export const VISUALIZE_KIT_NAMES = {
  classes: ["v-cards", "v-card", "v-callout", "v-badge", "v-list", "v-table", "v-matrix", "v-stat", "v-progress", "v-steps"],
  elements: ["v-bars", "v-line", "v-donut", "v-diff"],
  attributes: ["unit", "horizontal", "sort", "colors", "label", "file"],
  variants: ["ok", "warn", "bad", "info"],
  states: ["done", "open", "blocked", "run", "fail", "skip", "yes", "no", "part", "n"],
} as const;
