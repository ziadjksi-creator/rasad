/** What the screens may ask the engine. Same addresses as a web service, answered inside the phone. */
import { BY_HAND, STORE_KEYS, STORES, type ProductItem, type StoreKey } from '../types';
import { SOURCES } from '../catalog/stores';
import { Shop } from '../catalog/http';
import { textAt } from '../catalog/pack';
import { forgetManual, setManual } from '../manual';
import { forgetRejects, rejectedStores, setConfirmed, setReject } from '../rejects';
import { catDelete, catGet, catSet, kvDelete, ownSet } from '../storage';
import { autoNow, due, nextAt, setAuto, tried } from './auto';
import { backup, dropProject, forgetProjects, newProject, openProject, projects, renameProject, reportSet, restore, setReport } from './projects';
import { book, BY_NAME, READ, VOUCHED, type Query } from './book';
import { brandsNow, facets, market } from './market';
import { dropNames, liveStatus, look, lookup, near, warm } from './one';
import { compare, ownPage, ownStatus, setVat, type Tab } from './own';
import { parseText, type Parsed } from './parse-list';
import { itemOf } from './shelf';
import { halt, halted, hold, idle, namesLeft, start, state, stop, unfinished, type Mode } from './sync';
import { changes, forgetHistory, forgetWatch, historyOf, latestChange, reached, setWatch, watched, watchList, type Direction } from './watch';

const snapshot = () => ({
  ...state, seq: book.seq, auto: autoNow(), nextAt: nextAt(), total: book.n, hasStock: Boolean(book.qty), off: [...book.off], expired: [...book.expired].filter((k) => !book.off.has(k)), byNameToo: book.byNameToo, project: projects().list.find((p) => p.id === projects().current)?.name ?? '', lists: projects().list.length,
  shelves: Object.fromEntries(READ.map((k) => { const s = book.shelves[k]; return [k, { n: s.n, at: s.at || (book.asksOnly(k) && s.priced) || null, priced: s.priced || null, /** only asked about his items */ asks: book.asksOnly(k) }]; })),
});
export type Snapshot = ReturnType<typeof snapshot>;
const pick = (q: Query): Int32Array => book.select(q, q.brand !== undefined ? brandsNow().of : undefined);
const card = async (i: number) => ({ product: book.product(i), record: book.record(i), own: book.own?.sale[i] ? book.own.sale[i] / 100 : null, qty: book.qty?.[i] ?? null });
const view = (id: string) => {
  const i = book.find(id);
  return { product: i < 0 ? null : book.product(i), record: i < 0 ? null : book.record(i), history: i < 0 ? [] : historyOf(i), watch: watched(id), rejected: rejectedStores(id), off: [...book.off], unsought: i < 0 ? [] : book.unsought(i), nameless: i >= 0 && book.nameless(i) };
};
const at = (id: unknown): number => {
  const i = book.find(String(id ?? ''));
  if (i < 0) throw new Error('الصنف غير موجود في القائمة');
  return i;
};

/** The list is about to change under a running update: let it stop first. */
async function quiet(): Promise<void> {
  if (!state.running) return;
  stop();
  await idle();
}
/** Items leave or lists change places: nothing else may be under way. */
async function alone<T>(work: () => Promise<T>): Promise<T> {
  if (hold.on) throw new Error('لحظة، ما زال التغيير السابق يُحفظ');
  hold.on = true;
  try { await quiet(); dropNames(); return await work(); } finally { hold.on = false; }
}
/** Prices for a new list: names have to be looked for even when every shop was just read. */
export function update(mode: Mode = 'prices', light = false): void {
  tried();
  dropNames();
  start({ mode, light }).catch((e) => console.error('update failed', e));
}

async function bringIn(p: Parsed, mode: 'merge' | 'replace', keepOwn: boolean): Promise<{ added: number; total: number; own: number; stock: number; broken: number; odd: number }> {
  await quiet();
  const before = book.n;
  if (mode === 'replace') book.replace(p.items);
  else book.add(p.items);
  await book.stock(p.items, p.qty);
  await Promise.all([book.saveList(), book.saveLinks()]);
  if (p.own && !keepOwn) {
    await ownSet('prices', JSON.stringify(p.own));
    await book.loadOwn(true);
  }
  await catSet('last-list', { file: p.file, items: p.items, qty: p.qty });
  return { added: mode === 'replace' ? book.n : book.n - before, total: book.n, own: p.own ? Object.keys(p.own.rows).length : 0, stock: p.qty?.filter((x) => x > 0).length ?? 0, broken: p.broken, odd: p.odd };
}

/** Three products a shop has for sure, asked now. */
async function testShop(k: StoreKey): Promise<{ store: StoreKey; ok: boolean; ms: number; title: string | null; price: number | null; message: string }> {
  const t = Date.now();
  const s = book.shelves[k];
  try {
    const shop = new Shop(k, 2, undefined, 0, 2000, 1);
    let place = -1;
    for (let i = 0; i < s.n && place < 0; i++) if (!s.flags[i]) place = i;
    if (place < 0) return { store: k, ok: false, ms: 0, title: null, price: null, message: 'لم يُقرأ المتجر بعد' };
    let price = 0;
    const take = (list: { p: number }[]): void => { price = list[0]?.p ?? 0; };
    const id = textAt(s.ids, place);
    if (SOURCES[k]!.ask) await SOURCES[k]!.ask!(shop, [id], take);
    else await SOURCES[k]!.prices!(shop, [id], take, () => undefined);
    return { store: k, ok: true, ms: Date.now() - t, title: itemOf(s, place).n, price: price || null, message: price ? 'متصل' : 'متصل، والمنتج لم يعد موجوداً' };
  } catch (e) {
    return { store: k, ok: false, ms: Date.now() - t, title: null, price: null, message: e instanceof Error ? e.message : String(e) };
  }
}

/** The hour Android was asked for has come. */
export async function dueNow(light = false): Promise<void> {
  if (!state.running && autoNow().every !== 'off' && (due() || unfinished())) update('prices', light);
  else if (!state.running && namesLeft()) update('names');
  await idle();
}

type Answer = unknown;
export async function api(method: string, path: string, body: any): Promise<Answer> {
  const url = new URL(path, 'https://app.local');
  const p = url.searchParams;
  switch (`${method} ${url.pathname}`) {
    // --- the list
    case 'GET /api/home': return { status: snapshot(), kpis: book.kpis(p.get('stock') === '1') };
    case 'GET /api/status': return { status: snapshot(), ...(Number(p.get('seq')) !== book.seq ? { kpis: book.kpis(p.get('stock') === '1') } : {}) };
    case 'GET /api/facets': return facets();
    case 'POST /api/list': {
      await book.loadOwn();
      const all = pick(body?.query ?? {});
      const from = Math.max(0, Number(body?.from) || 0);
      const size = Math.min(200, Number(body?.size) || 40);
      return { seq: book.seq, total: all.length, rows: await Promise.all(Array.from(all.subarray(from, from + size), card)) };
    }
    case 'GET /api/market': return market();
    // --- updates
    case 'POST /api/update': {
      if (body?.stop) halt();
      else if (!state.running) {
        const only = Array.isArray(body?.ids) ? body.ids.map((id: string) => book.find(id)).filter((i: number) => i >= 0) : body?.query ? [...pick(body.query)] : undefined;
        tried();
        dropNames();
        start({ mode: body?.mode === 'full' ? 'full' : 'prices', only }).catch((e) => console.error('update failed', e));
      }
      return { status: snapshot() };
    }
    case 'POST /api/due': await dueNow(); return { status: snapshot() };
    case 'POST /api/auto': await setAuto(body ?? {}); return { status: snapshot() };
    case 'POST /api/test': return { results: await Promise.all(READ.map(testShop)) };
    // --- one item
    case 'POST /api/lookup': {
      const id = String(body?.barcode ?? '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).trim();
      if (!/^[\w-]{4,64}$/.test(id)) throw new Error('اكتب باركوداً صحيحاً');
      await lookup(id);
      return view(id);
    }
    case 'POST /api/refresh': {
      const stores = Array.isArray(body?.stores) ? READ.filter((k) => body.stores.includes(k)) : READ;
      await look(at(body?.id), stores, Boolean(body?.again));
      return view(String(body.id));
    }
    case 'GET /api/warm': warm(); return {};
    case 'GET /api/live': return liveStatus(p.get('id') || '');
    case 'GET /api/product': return view(p.get('id') || '');
    case 'POST /api/reject': {
      const i = at(body?.id);
      const k = body?.store as StoreKey;
      const now = book.result(i, k);
      if (!READ.includes(k)) throw new Error('لا يوجد سعر لهذا المتجر');
      if (body?.on !== false && !now?.found) throw new Error('لا يوجد سعر لهذا المتجر');
      await setReject(book.product(i), k, body?.on === false ? null : now);
      if (body?.on !== false) await setConfirmed(book.ids[i], k, null);
      await look(i, [k], true);
      return view(String(body.id));
    }
    case 'POST /api/manual': {
      const i = at(body?.id);
      const k = body?.store as StoreKey;
      const price = body?.price === null ? null : Math.round(Number(body?.price) * 100) / 100;
      if (!BY_HAND.includes(k) || (price !== null && !(price > 0 && price < 50_000))) throw new Error('اكتب سعراً صحيحاً');
      const site = STORES[k].site.split('.').slice(-2).join('.');
      let url: string | undefined;
      try { const u = new URL(String(body?.url ?? '')); if (u.protocol === 'https:' && (u.hostname === site || u.hostname.endsWith(`.${site}`))) url = u.href.slice(0, 600); } catch { /* typed, with no page */ }
      const title = url && typeof body?.title === 'string' ? body.title.replace(/\s+/g, ' ').trim().slice(0, 300) || undefined : undefined;
      await setManual(k, book.ids[i], price, { ...(url ? { url } : {}), ...(title ? { title } : {}) });
      book.count();
      return view(String(body.id));
    }
    // An approximate match he looked at and found right
    case 'POST /api/confirm': {
      const i = at(body?.id);
      const k = body?.store as StoreKey;
      const now = BY_NAME.includes(k) ? book.result(i, k) : null;
      if (!now?.found || now.matchMethod !== 'name_fuzzy') throw new Error('لا يوجد سعر تقريبي لهذا المتجر');
      await setConfirmed(book.ids[i], k, now.url);
      book.links[k].sure[i] = VOUCHED;
      await book.saveLinks([k]);
      book.count();
      return view(String(body.id));
    }
    // "Not found by name": the nearest products there, and the one he picks
    case 'GET /api/near': {
      const i = at(p.get('id'));
      const k = p.get('store') as StoreKey;
      return { items: (await near(i, k)).map(({ at: a }) => { const x = itemOf(book.shelves[k], a); return { at: a, title: x.n, price: x.p, url: x.url, pic: x.pic }; }) };
    }
    case 'POST /api/pick': {
      const i = at(body?.id);
      const k = body?.store as StoreKey;
      const s = BY_NAME.includes(k) ? book.shelves[k] : null;
      const a = Number(body?.at);
      const url = s && a >= 0 && a < s.n ? itemOf(s, a).url : null;
      if (!url || url !== body?.url) throw new Error('المنتج لم يعد موجوداً، افتح القائمة مرة أخرى');
      await setConfirmed(book.ids[i], k, url);
      Object.assign(book.links[k].at, { [i]: a });
      book.links[k].sure[i] = VOUCHED;
      book.links[k].tried[i] = 10;
      await look(i, [k], false, false);
      return view(String(body.id));
    }
    case 'POST /api/rename': {
      const i = at(body?.id);
      const name = String(body?.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
      if (name.length < 2) throw new Error('اكتب اسم الصنف');
      book.rename(i, { name });
      await book.saveList();
      if (!state.running) await look(i, BY_NAME, true).catch(() => undefined); // another name finds other products
      else book.count();
      return view(String(body.id));
    }
    case 'POST /api/remove': return alone(async () => {
      const gone = new Set<number>((Array.isArray(body?.ids) ? body.ids : []).map((id: string) => book.find(String(id))).filter((i: number) => i >= 0));
      if (!gone.size) throw new Error('لم تحدد أصنافاً');
      for (const i of gone) if (watched(book.ids[i])) setWatch(book.ids[i], false);
      await book.remove(gone);
      return { removed: gone.size, total: book.n };
    });
    case 'POST /api/scan-names': await book.setByName(body?.on !== false); return { status: snapshot() };
    case 'POST /api/shops': {
      const off = (Array.isArray(body?.off) ? body.off : []).filter((k: StoreKey) => STORE_KEYS.includes(k)) as StoreKey[];
      if (STORE_KEYS.length - new Set(off).size < 2) throw new Error('اترك متجرين على الأقل في المقارنة');
      const back = READ.filter((k) => book.off.has(k) && !off.includes(k));
      await book.setOff([...new Set(off)]);
      // One that comes back after a day away brings its prices with it
      if (!state.running && back.some((k) => Date.now() - (Date.parse(book.shelves[k].priced) || 0) > 86400_000)) update('prices');
      return { status: snapshot(), kpis: book.kpis() };
    }
    // --- a list for each client, and the backup
    case 'GET /api/projects': return projects();
    case 'POST /api/projects': {
      const id = String(body?.id ?? '');
      if (body?.do === 'rename') await renameProject(id, body?.name);
      else if (body?.do === 'drop') await dropProject(id);
      else {
        await alone(async () => openProject(body?.do === 'new' ? await newProject(body?.name) : id));
        if (book.n) update('prices');
      }
      return projects();
    }
    case 'GET /api/report': return reportSet();
    case 'POST /api/report': return setReport(body ?? {});
    case 'GET /api/backup': return backup();
    case 'POST /api/backup': return { lists: await restore(body as Blob) };
    // --- bringing items in, and out
    case 'POST /api/import': {
      const mode = body?.mode === 'replace' ? 'replace' : 'merge';
      const parsed = body?.from === 'file' ? await catGet<Parsed>('incoming') : parseText(String(body?.text ?? ''));
      if (!parsed?.items.length) throw new Error('لم أجد باركودات صحيحة');
      const out = await bringIn(parsed, mode, false);
      if (body?.from === 'file') await catSet('incoming', null);
      update('prices');
      return out;
    }
    case 'POST /api/restore': {
      const last = await catGet<{ file: string; items: ProductItem[]; qty: number[] | null }>('last-list');
      if (!last?.items.length) throw new Error('لا توجد قائمة محفوظة');
      const out = await bringIn({ ...last, own: null, rows: last.items.length, broken: 0, odd: 0 }, 'replace', true);
      update('prices');
      return out;
    }
    case 'POST /api/clear': {
      await quiet();
      const last = await catGet('last-list');
      book.replace([]);
      await book.stock([], null);
      await Promise.all([book.saveList(), book.saveLinks()]);
      if (last) await catSet('last-list', last);
      if (body?.history) { forgetHistory(); book.logs = []; await catSet('logs', []); }
      return { status: snapshot(), kpis: book.kpis() };
    }
    // Everything that is his. What the shops sell stays: it is not his data, and reading it again costs 55 MB
    case 'POST /api/wipe': {
      halt();
      await idle();
      dropNames();
      book.replace([]);
      book.logs = [];
      book.asked.clear();
      await book.stock([], null);
      await Promise.all([
        book.saveList(), book.saveLinks(), catSet('logs', []), catDelete('last-list'), catDelete('incoming'), ownSet('prices', ''),
        forgetWatch(), forgetManual(), forgetRejects(), book.setOff([]), forgetProjects(), kvDelete('file:data/custom-catalog.json'), kvDelete('file:src/data/catalog.json'),
      ]);
      await book.loadOwn(true);
      book.count();
      return { status: snapshot(), kpis: book.kpis() };
    }
    // --- following
    case 'GET /api/summary': return { watch: watchList().map((w) => w.id), latest: latestChange(), reached: reached().length, reachedNames: reached().map((w) => w.name).slice(0, 5) };
    case 'GET /api/watch': return { items: watchList().map((w) => ({ id: w.id, ...view(w.id), history: [] })) };
    case 'POST /api/watch': {
      const t = Number(body?.target);
      setWatch(String(body?.id), body?.on !== false, 'target' in (body ?? {}) ? (t > 0 && t < 50_000 ? Math.round(t * 100) / 100 : null) : undefined);
      return view(String(body?.id));
    }
    case 'GET /api/changes': return changes((p.get('dir') || 'all') as Direction, (p.get('store') || '') as StoreKey | '', Number(p.get('from')) || 0, Math.min(200, Number(p.get('size')) || 60));
    // --- his own prices
    case 'GET /api/own': return ownPage((p.get('tab') || 'above') as Tab, Number(p.get('from')) || 0, Math.min(200, Number(p.get('size')) || 60), p.get('stock') === '1');
    case 'GET /api/own/item': { const i = book.find(p.get('id') || ''); return { ...(await ownStatus()), row: i < 0 || !(await book.loadOwn()) ? null : await compare(i) }; }
    case 'POST /api/own': if (typeof body?.vat === 'boolean') await setVat(body.vat); return ownStatus();
    case 'POST /api/shop-export': {
      const k = body?.store as StoreKey;
      if (!READ.includes(k)) throw new Error('المتجر ده بيتاخد سعره باليد، ومالوش كتالوج يتحمّل');
      const { shopWorkbook } = await import('./shop-excel');
      return shopWorkbook(k);
    }
    case 'POST /api/export': {
      const { workbook } = await import('./excel');
      const items = body?.ids ? body.ids.map((id: string) => book.find(id)).filter((i: number) => i >= 0) : [...pick(body?.query ?? {})];
      return workbook(items, body?.name);
    }
    default: throw new Error(`Not found: ${method} ${url.pathname}`);
  }
}

