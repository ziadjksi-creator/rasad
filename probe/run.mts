import { Shop } from './cat/http.ts';
import { algoliaInit, type Index } from './cat/algolia.ts';
import { NAHDI } from './cat/stores.ts';
const DAR='https://api.lableb.com/v2/projects/salla_1945128061/indices/index/search/default?apikey=jaLzW7576005--A-8-Us-kWgIHki2sYR7YC1S&q=*';
const sh=new Shop('dar',2); const page=async(u:string)=>{try{const r=await fetch(u,{headers:{'User-Agent':'RasadPriceApp/2.0 (personal price comparison)'},signal:AbortSignal.timeout(20000)});const t=await r.text();return {s:r.status,av:[...new Set([...t.matchAll(/schema\.org\/(InStock|OutOfStock|SoldOut|PreOrder|Discontinued)|"availability":\s*"([^"]+)"/g)].map(m=>m[1]??m[2]))].join(','),t}}catch(e){return{s:0,av:String(e).slice(0,60),t:''}}};
const tally:any={};
for(let skip=0;skip<27000;skip+=900){const d:any=await sh.json(`${DAR}&limit=100&filter=lang:ar&sort=updated_at%20desc&skip=${skip}`,{},30000);for(const h of d.response.results){const k=[h.status,h.is_available,h.stock_quantity===null?'null':h.stock_quantity===undefined?'undef':h.stock_quantity>0?'>0':h.stock_quantity].join('|');(tally[k]??=[]).push(h)}}
console.log('DAR tally',JSON.stringify(Object.fromEntries(Object.entries(tally).map(([k,v]:any)=>[k,v.length]))));
const first:any=Object.values(tally)[0];console.log('fields',Object.keys(first[0]).join(' '));
for(const [k,v] of Object.entries(tally) as any)for(const h of v.filter((_:any,i:number)=>i%Math.max(1,Math.floor(v.length/9))===0).slice(0,9)){const p=await page(h.url);console.log('DAR',k,'| page',p.s,p.av,'| upd',h.updated_at,/نفدت الكمية|نفذت الكمية|out of stock/i.test(p.t),h.url.slice(0,110));await new Promise(r=>setTimeout(r,700))}
for(const f of ['OOS','Regular']){const d:any=await new Shop('n',1).json(`https://${NAHDI.app.toLowerCase()}-dsn.algolia.net/1/indexes/${NAHDI.index}/query`,algoliaInit(NAHDI,{query:'شامبو',filters:`hidden_item:${f}`,hitsPerPage:12}));
 if(f==='OOS')console.log('NAHDI fields',JSON.stringify(d.hits[0]).slice(0,2500));
 for(const h of d.hits){const p=await page('https://www.nahdionline.com/ar-sa/pdp/'+h.sku);console.log('NAHDI',f,'in_stock',h.in_stock,'| page',p.s,p.av,p.t.length,h.name.slice(0,50));await new Promise(r=>setTimeout(r,900))}
 const c:any=await new Shop('n',1).json(`https://${NAHDI.app.toLowerCase()}-dsn.algolia.net/1/indexes/${NAHDI.index}/query`,algoliaInit(NAHDI,{query:'',hitsPerPage:0,facets:['*'],maxValuesPerFacet:6}));if(f==='OOS')console.log('FACETS',JSON.stringify(c.facets).slice(0,2500));}
