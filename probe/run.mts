import { Shop } from './cat/http.ts'; import { algoliaInit } from './cat/algolia.ts'; import { WHITES, BOOTS, CARE, ucpInit } from './cat/stores.ts';
const DAR='https://api.lableb.com/v2/projects/salla_1945128061/indices/index/search/default?apikey=jaLzW7576005--A-8-Us-kWgIHki2sYR7YC1S&q=*';
const NICE={app:'E49BSRDT7I',key:'cd880ab2b70d0c7d0dc6c334a106ccde',index:'prod_products_data_web_replica'};
const sh=new Shop('x',2,undefined,100,3000,1);
const r0:any=await sh.json(`${DAR}&limit=60&filter=lang:ar&skip=300`);const hs=r0.response.results.filter((h:any)=>h.skus?.length);const codes=hs.map((h:any)=>String(h.skus[0]));const ids=hs.map((h:any)=>h.id);
console.log('sample',hs.length,JSON.stringify(hs[0].skus));
const tryF=async(name:string,f:string)=>{const t=Date.now();try{const d:any=await sh.json(`${DAR}&limit=100&filter=${f}`);const got=new Set(d.response.results.map((h:any)=>h.id));console.log(name,'found',d.response.found_documents,'mine',ids.slice(0,5).filter((i:string)=>got.has(i)).length,'/5',Date.now()-t,'ms',JSON.stringify(d).length)}catch(e){console.log(name,String(e).slice(0,200))}};
const e=encodeURIComponent;const i5=ids.slice(0,5),c5=codes.slice(0,5);


const num=codes.filter((c:string)=>/^\d{6,14}$/.test(c));
{const part=num.slice(0,40);const d:any=await sh.json(`${DAR}&limit=100&filter=${e(`skus:(${part.join(' ')})`)}`);const got=new Set(d.response.results.flatMap((h:any)=>(h.skus||[]).map(String)));const miss=part.filter((c:string)=>!got.has(c));console.log('asked',part.length,'found',d.response.found_documents,'missing',miss.join());
 for(const m of miss.slice(0,4)){for(const f of [m,m.replace(/^0+/,''),'0'+m]){const x:any=await sh.json(`${DAR}&limit=4&filter=skus:${f}`);console.log(' ',f,x.response.found_documents)}const w:any=hs.find((h:any)=>String(h.skus[0])===m);console.log('  is',w.id,w.status,JSON.stringify(w.skus))}
 const d2:any=await sh.json(`${DAR}&limit=100&filter=${e(`skus:(${part.join(' ')})`)}&filter=lang:ar`);console.log('with lang',d2.response.found_documents);}
for(const [n,a,fs,get] of [['nice',NICE,['isbn','barcodes','sku','product_id'],(h:any)=>h.isbn||h.barcodes?.[0]],['boots',BOOTS,['attr_aims_barcode','sku'],(h:any)=>h.attr_aims_barcode]] as any){
 const u=`https://${a.app.toLowerCase()}-dsn.algolia.net/1/indexes/${a.index}/query`;const d:any=await sh.json(u,algoliaInit(a,{query:'',hitsPerPage:5,page:3,attributesToHighlight:[]}));const h=d.hits.find((x:any)=>get(x));const c=get(h);console.log(n,JSON.stringify(c));
 for(const f of fs){const v=f==='sku'?h.sku:f==='product_id'?h.product_id:[c].flat()[0];for(const q of [`${f}:"${v}"`,`${f}=${v}`]){const r:any=await sh.json(u,algoliaInit(a,{query:'',filters:q,hitsPerPage:3})).catch((x:any)=>({nbHits:String(x).slice(0,90)}));console.log(' ',f,q.includes('=')?'=':':',r.nbHits)}}
 const r:any=await sh.json(u,algoliaInit(a,{query:String([c].flat()[0]),hitsPerPage:3}));console.log('  plain query',r.nbHits)}
