import { Shop } from './cat/http.ts'; import { algoliaInit } from './cat/algolia.ts'; import { WHITES, BOOTS, CARE, ucpInit } from './cat/stores.ts';
const DAR='https://api.lableb.com/v2/projects/salla_1945128061/indices/index/search/default?apikey=jaLzW7576005--A-8-Us-kWgIHki2sYR7YC1S&q=*';
const NICE={app:'E49BSRDT7I',key:'cd880ab2b70d0c7d0dc6c334a106ccde',index:'prod_products_data_web_replica'};
const sh=new Shop('x',2,undefined,100,3000,1);
const r0:any=await sh.json(`${DAR}&limit=60&filter=lang:ar&skip=300`);const hs=r0.response.results.filter((h:any)=>h.skus?.length);const codes=hs.map((h:any)=>String(h.skus[0]));const ids=hs.map((h:any)=>h.id);
console.log('sample',hs.length,JSON.stringify(hs[0].skus));
const tryF=async(name:string,f:string)=>{const t=Date.now();try{const d:any=await sh.json(`${DAR}&limit=100&filter=${f}`);const got=new Set(d.response.results.map((h:any)=>h.id));console.log(name,'found',d.response.found_documents,'mine',ids.slice(0,5).filter((i:string)=>got.has(i)).length,'/5',Date.now()-t,'ms',JSON.stringify(d).length)}catch(e){console.log(name,String(e).slice(0,200))}};
const e=encodeURIComponent;const i5=ids.slice(0,5),c5=codes.slice(0,5);

const num=codes.filter((c:string)=>/^\d{8,14}$/.test(c));
for(const n of [10,25,50]){await tryF('id:('+n+')',e(`id:(${ids.slice(0,n).join(' ')})`));await tryF('skus:('+n+')',e(`skus:(${num.slice(0,n).join(' ')})`));await tryF('skus OR '+n,e(num.slice(0,n).map((x:string)=>`skus:${x}`).join(' OR ')));}
{const d:any=await sh.json(`${DAR}&limit=100&filter=${e(`skus:(${num.slice(0,10).join(' ')})`)}`).catch((x:any)=>({response:{results:[]}}));console.log('skus() right:',num.slice(0,10).filter((c:string)=>d.response.results.some((h:any)=>h.skus.map(String).includes(c))).length,'/10')}
const own=async(name:string,a:any,field:(h:any)=>string[])=>{const d:any=await sh.json(`https://${a.app.toLowerCase()}-dsn.algolia.net/1/indexes/${a.index}/query`,algoliaInit(a,{query:'',hitsPerPage:60,page:3,attributesToHighlight:[]}));const cs=d.hits.map((h:any)=>field(h)[0]).filter((c:any)=>/^\d{8,14}$/.test(c)).slice(0,40);
 const t=Date.now();const r:any=await sh.json(`https://${a.app.toLowerCase()}-dsn.algolia.net/1/indexes/*/queries`,algoliaInit(a,{requests:cs.map((c:string)=>({indexName:a.index,query:c,hitsPerPage:3,typoTolerance:false,attributesToHighlight:[]}))}));
 const ok=r.results.filter((x:any,i:number)=>x.hits.some((h:any)=>field(h).some((c)=>c.replace(/^0+/,'')===cs[i].replace(/^0+/,'')))).length;console.log(name,'own codes',cs.length,'found again',ok,Date.now()-t,'ms')};
const j=(v:any)=>[v].flat().filter(Boolean).map(String);
await own('whites',WHITES,(h)=>j(h.gtin)); await own('nice',NICE,(h)=>[...j(h.isbn),...j(h.barcodes)]); await own('boots',BOOTS,(h)=>j(h.attr_aims_barcode));
{const d:any=await sh.json(CARE,ucpInit({filters:{price:{min:2000,max:2500}},pagination:{limit:40}}));const cs=d.products.map((p:any)=>p.variants[0].sku).filter((c:string)=>/^\d{8,14}$/.test(c));for(const par of [4,8]){const s2=new Shop('y'+par,par,undefined,0,3000,2);const t=Date.now();const r=await Promise.all(cs.slice(0,32).map((c:string)=>s2.json(CARE,ucpInit({query:c,pagination:{limit:5}})).then((x:any)=>(x.products||[]).some((p:any)=>p.variants.some((v:any)=>v.sku===c)),(x:any)=>String(x).slice(0,60))));console.log('care',par,'at once: 32 codes, right',r.filter((x)=>x===true).length,Date.now()-t,'ms',r.filter((x)=>typeof x==='string').slice(0,2).join())}}
