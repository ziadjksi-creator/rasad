import { Shop } from './cat/http.ts'; import { algoliaInit } from './cat/algolia.ts'; import { WHITES, BOOTS, CARE, ucpInit } from './cat/stores.ts';
const DAR='https://api.lableb.com/v2/projects/salla_1945128061/indices/index/search/default?apikey=jaLzW7576005--A-8-Us-kWgIHki2sYR7YC1S&q=*';
const NICE={app:'E49BSRDT7I',key:'cd880ab2b70d0c7d0dc6c334a106ccde',index:'prod_products_data_web_replica'};
const sh=new Shop('x',2,undefined,100,3000,1);
const r0:any=await sh.json(`${DAR}&limit=60&filter=lang:ar&skip=300`);const hs=r0.response.results.filter((h:any)=>h.skus?.length);const codes=hs.map((h:any)=>String(h.skus[0]));const ids=hs.map((h:any)=>h.id);
console.log('sample',hs.length,JSON.stringify(hs[0].skus));
const tryF=async(name:string,f:string)=>{const t=Date.now();try{const d:any=await sh.json(`${DAR}&limit=100&filter=${f}`);const got=new Set(d.response.results.map((h:any)=>h.id));console.log(name,'found',d.response.found_documents,'mine',ids.slice(0,5).filter((i:string)=>got.has(i)).length,'/5',Date.now()-t,'ms',JSON.stringify(d).length)}catch(e){console.log(name,String(e).slice(0,200))}};
const e=encodeURIComponent;const i5=ids.slice(0,5),c5=codes.slice(0,5);
await tryF('id one',`id:${e(i5[0])}`);
await tryF('id (a OR b)',e(`id:(${i5.join(' OR ')})`));
await tryF('id:a OR id:b',e(i5.map((x:string)=>`id:${x}`).join(' OR ')));
await tryF('id:a,b',`id:${i5.join(',')}`);
await tryF('id:(a b)',e(`id:(${i5.join(' ')})`));
await tryF('sku (a OR b)',e(`skus:(${c5.join(' OR ')})`));
await tryF('sku OR sku',e(c5.map((x:string)=>`skus:${x}`).join(' OR ')));
await tryF('sku a,b',`skus:${c5.join(',')}`);
await tryF('sku 50 OR',e(`skus:(${codes.slice(0,50).join(' OR ')})`)); await tryF('id 50 OR',e(`id:(${ids.slice(0,50).join(' OR ')})`));
for(let i=0;i<4;i++){const t=Date.now();await sh.json(`${DAR}&limit=4&filter=skus:${codes[i]}`);console.log('dar single',Date.now()-t,'ms')}
{const t=Date.now();await sh.json(`${DAR}&limit=100&filter=lang:ar&skip=1000`);console.log('dar page of 100',Date.now()-t,'ms')}
for(const [n,a,q] of [['whites',WHITES,{}],['nice',NICE,{}],['boots',BOOTS,{}]] as any){const t=Date.now();const d:any=await sh.json(`https://${a.app.toLowerCase()}-dsn.algolia.net/1/indexes/*/queries`,algoliaInit(a,{requests:codes.slice(0,50).map((c:string)=>({indexName:a.index,query:c,hitsPerPage:3,typoTolerance:false,attributesToHighlight:[]}))})).catch((e:any)=>({err:String(e)}));
 if(d.err){console.log(n,d.err.slice(0,200));continue}console.log(n,'50 codes in one:',d.results.filter((r:any,i:number)=>r.hits.some((h:any)=>JSON.stringify(h).includes(codes[i].replace(/^0+/,'')))).length,'found,',Date.now()-t,'ms',JSON.stringify(d).length)}
{const t=Date.now();const all:string[]=[];for(let i=0;i<6;i++){const t1=Date.now();const d:any=await sh.json(CARE,ucpInit({query:codes[i],pagination:{limit:5}}));console.log('care find',codes[i],(d.products||[]).map((p:any)=>p.variants?.[0]?.sku).join(),Date.now()-t1,'ms');all.push(...(d.products||[]).map((p:any)=>p.variants[0].id))}
 for(const q of [codes.slice(0,6).join(' '),codes.slice(0,6).join(' OR ')]){const d:any=await sh.json(CARE,ucpInit({query:q,pagination:{limit:50}}));console.log('care many',(d.products||[]).length)}
 for(const n of [10,20]){try{const t2=Date.now();const first:any=await sh.json(CARE,ucpInit({filters:{price:{min:1000,max:1500}},pagination:{limit:50}}));const v=first.products.map((p:any)=>p.variants[0].id).slice(0,n);const t3=Date.now();const d:any=await sh.json(CARE.replace('search','lookup'),ucpInit({ids:v}));console.log('care lookup',n,d.products.length,Date.now()-t3,'ms')}catch(e){console.log('care lookup',n,String(e).slice(0,160))}}}
