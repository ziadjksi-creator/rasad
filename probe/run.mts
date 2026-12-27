import { Shop } from './cat/http.ts';
import { algoliaInit } from './cat/algolia.ts';
import { NAHDI } from './cat/stores.ts';
const page=async(u:string)=>{try{const r=await fetch(u,{headers:{'User-Agent':'RasadPriceApp/2.0 (personal price comparison)'},signal:AbortSignal.timeout(20000)});return {s:r.status,t:await r.text()}}catch(e){return{s:0,t:''}}};
const seen:any={OOS:{},Regular:{}};
for(const f of ['OOS','Regular'])for(const q of ['شامبو','كريم','بلسم','عطر','معجون']){const d:any=await new Shop('n',1).json(`https://${NAHDI.app.toLowerCase()}-dsn.algolia.net/1/indexes/${NAHDI.index}/query`,algoliaInit(NAHDI,{query:q,filters:`hidden_item:${f}`,hitsPerPage:40}));
 for(const h of d.hits.filter((_:any,i:number)=>i%7===3).slice(0,5)){const p=await page('https://www.nahdionline.com/ar-sa/pdp/'+h.sku);const t=p.t.replace(/\\"/g,'"');
  const at=t.indexOf(String(h.sku));const keys=new Set([...t.matchAll(/"([a-zA-Z_]*(?:stock|avail|salable|sellable|purchas|qty|quantity|hidden)[a-zA-Z_]*)":("[^"]{0,30}"|[\w.\-]+)/gi)].map(m=>m[1]+'='+m[2]));
  for(const k of keys)seen[f][k]=(seen[f][k]??0)+1;seen[f].n=(seen[f].n??0)+1;
  const ld=[...t.matchAll(/"offers":\{[^}]{0,300}\}/g)].map(m=>m[0]).slice(0,1);
  const words=['أضف إلى السلة','أضف للسلة','أبلغني','غير متوفر','نفد','نفذ','Notify','متوفر'].filter(w=>t.includes(w));
  console.log(f,p.s,h.sku,h.name.slice(0,40),JSON.stringify(ld).slice(0,260),words.join('/'));await new Promise(r=>setTimeout(r,800))}}
for(const f of ['OOS','Regular'])console.log(f,JSON.stringify(Object.fromEntries(Object.entries(seen[f]).sort((a:any,b:any)=>b[1]-a[1]).slice(0,70))));
// has every item the fields that tell stores and delivery?
const one:any=await new Shop('n',1).json(`https://${NAHDI.app.toLowerCase()}-dsn.algolia.net/1/indexes/${NAHDI.index}/query`,algoliaInit(NAHDI,{query:'شامبو',filters:'hidden_item:OOS',hitsPerPage:1,attributesToHighlight:[]}));console.log(JSON.stringify(one.hits[0]).slice(0,5000));
