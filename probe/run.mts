import fs from 'node:fs';
import { SOURCES, type Item, type Price } from './cat/stores.ts';
import { Shop } from './cat/http.ts';
import { algoliaInit } from './cat/algolia.ts';
const all: Record<string, Item[]> = {};
const pick=<T,>(a:T[],n:number)=>{const b=[...a];for(let i=b.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[b[i],b[j]]=[b[j],b[i]]}return b.slice(0,n)};
for (const [k, src] of Object.entries(SOURCES) as any) {
  const t=Date.now(); const got=new Map<string,Item>(); let raw=0;
  try {
    const out=await src.read({shop:new Shop(k,src.parallel),since:null,take:(l:Item[])=>{raw+=l.length;for(const x of l)got.set(x.i,x)},known:()=>true,alias:()=>{},progress:()=>{}});
    all[k]=[...got.values()];
    console.log('READ',k,'expected',out.expected,'taken',raw,'distinct',got.size,'withcode',all[k].filter(x=>x.b?.length).length,'out',all[k].filter(x=>x.x).length,Math.round((Date.now()-t)/1000)+'s');
    fs.writeFileSync(`out/${k}.dump`,JSON.stringify(all[k]));
  } catch(e){console.log('READ',k,'FAILED',String(e).slice(0,300));all[k]=[...got.values()];continue}
  const ask=src.prices??src.ask; const ids=pick(all[k],src.prices?1000:60).map(x=>x.i); const res:Price[]=[];
  try{ await ask(new Shop(k,2),ids,(l:Price[])=>res.push(...l),()=>{});
    const gone=res.filter(x=>!(x.p>0)); const diff=res.filter(x=>x.p>0&&Math.abs(x.p-got.get(x.i)!.p)>0.011); const xx=res.filter(x=>x.p>0&&!!x.x!==!!got.get(x.i)!.x);
    console.log('PRICES',k,'asked',ids.length,'answered',res.length,'GONE',gone.length,'differ',diff.length,'stock differs',xx.length,JSON.stringify(gone.slice(0,3)),JSON.stringify(diff.slice(0,3).map(d=>[d,got.get(d.i)!.p])));
  }catch(e){console.log('PRICES',k,'FAILED',String(e).slice(0,300))}
}
// barcodes other shops sell and this one is said not to have: asked of the shop's own search
const bare=(s:string)=>s.replace(/^0+/,'');
const cs=['daralamirat','niceone','careoutlet','whites','boots'];
const has:any={};for(const k of cs)has[k]=new Set((all[k]||[]).flatMap(x=>x.b||[]).map(bare));
const S:any=await import('./cat/stores.ts');
const NICE={app:'E49BSRDT7I',key:'cd880ab2b70d0c7d0dc6c334a106ccde',index:'prod_products_data_web_replica'};
for(const k of cs){
  const miss=pick([...new Set(cs.filter(c=>c!==k).flatMap(c=>(all[c]||[]).flatMap(x=>x.b||[])))].filter(c=>c.length>=12&&!has[k].has(bare(c))),120); let n=0,err=0;const ex:any[]=[];
  for(const c of miss){try{ let x:any=null;
    if((SOURCES as any)[k].find) x=await (SOURCES as any)[k].find(new Shop(k,1,undefined,0,3000,2),c);
    else {const a=k==='niceone'?NICE:S.BOOTS; const d:any=await new Shop(k,1,undefined,0,3000,2).json(`https://${a.app.toLowerCase()}-dsn.algolia.net/1/indexes/${a.index}/query`,algoliaInit(a,{query:c,hitsPerPage:3,typoTolerance:false})); const h=(d.hits||[]).find((h:any)=>JSON.stringify(h).includes(bare(c))); if(h)x={i:h.product_id??h.sku,n:h.ar?.name??h.title,p:h.price??h.final_price}}
    if(x){n++;if(ex.length<4)ex.push([c,x.i,x.n,x.p,(all[k]||[]).some(y=>y.i===String(x.i))])} }catch(e){err++; if(err<3)console.log('  err',k,String(e).slice(0,160))}}
  console.log('MISSED',k,'asked',miss.length,'really there',n,'errors',err,JSON.stringify(ex));
}
