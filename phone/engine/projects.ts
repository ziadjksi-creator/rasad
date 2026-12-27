/**
 * One list for each client. The open one lives where the list always lived; the others wait, whole, under a key of
 * their own, with their links, so that opening one asks nobody for anything. The same bundles make the backup file.
 */
import { gunzipSync, gzipSync, strFromU8, strToU8 } from 'fflate';
import type { ProductItem, StoreKey } from '../types';
import { MATCH_VERSION } from '../catalog/match';
import { SOURCES } from '../catalog/stores';
import { loadManual } from '../manual';
import { loadRejects } from '../rejects';
import { catDelete, catGet, catSet, kvGet, kvSet, ownGet, ownSet } from '../storage';
import { book, READ, type Link, type Log } from './book';
import { setVat } from './own';
import { loadWatch } from './watch';

/** What a report says about who made it and for whom, and how it suggests a price. */
export interface ReportSet { by: string; client: string; /** no cost, supplier or suggested price */ hide: boolean; /** percent under the market */ under: number; /** least percent over the cost */ margin: number }
export const REPORT: ReportSet = { by: '', client: '', hide: false, under: 1, margin: 10 };
export const reportSet = async (): Promise<ReportSet> => ({ ...REPORT, ...(await kvGet<Partial<ReportSet>>('report')) });
export async function setReport(p: Partial<ReportSet>): Promise<ReportSet> {
  const now = await reportSet();
  const text = (v: unknown, old: string): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 60) : old);
  const share = (v: unknown, old: number, most: number): number => (typeof v === 'number' && v >= 0 && v <= most ? Math.round(v * 10) / 10 : old);
  const next: ReportSet = { by: text(p.by, now.by), client: text(p.client, now.client), hide: typeof p.hide === 'boolean' ? p.hide : now.hide, under: share(p.under, now.under, 50), margin: share(p.margin, now.margin, 200) };
  await kvSet('report', next);
  return next;
}

/** Everything that belongs to one list and is not the shops'. */
interface Bundle {
  items: ProductItem[]; qty: number[] | null; own: string; vat: boolean; phone: unknown; manual: unknown; rejects: unknown; confirmed: unknown; off: StoreKey[]; report: Partial<ReportSet>;
  /** by place on the shops' shelves, so good on this phone alone */ links?: Record<string, Link>; /** what the names were looked for with */ match?: number; logs?: Log[]; added?: number[];
}
export interface Project { id: string; name: string; total: number; at: string }
interface Saved { current: string; list: Project[]; /** cut short while opening `current`: done again at the next start */ opening?: boolean }
let saved: Saved = { current: '1', list: [{ id: '1', name: 'قائمتي', total: 0, at: '' }] };
export const projects = (): { current: string; list: Project[] } => ({ current: saved.current, list: saved.list.map((p) => (p.id === saved.current ? { ...p, total: book.n } : p)) });
const keep = (p: Partial<Saved>): Promise<void> => catSet('projects', (saved = { ...saved, ...p }));
const cleanName = (s: unknown): string => {
  const name = String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 50);
  if (!name) throw new Error('اكتب اسم القائمة');
  return name;
};

async function pack(whole: boolean): Promise<Bundle> {
  const [own, vat, phone, manual, rejects, confirmed, off, report] = await Promise.all([ownGet<string>('prices'), ownGet<boolean>('vat'), kvGet('phone'), kvGet('manual'), kvGet('rejects'), kvGet('confirmed'), kvGet<StoreKey[]>('off'), kvGet<Partial<ReportSet>>('report')]);
  return {
    items: Array.from({ length: book.n }, (_, i) => book.product(i)), qty: book.qty ? [...book.qty] : null, own: own ?? '', vat: Boolean(vat), phone, manual, rejects, confirmed, off: off ?? [], report: report ?? {},
    ...(whole ? { match: MATCH_VERSION, links: { ...book.links }, logs: book.logs, added: [...book.added] } : {}),
  };
}
async function unpack(b: Bundle): Promise<void> {
  await Promise.all([ownSet('prices', b.own ?? ''), setVat(Boolean(b.vat)), kvSet('phone', b.phone ?? {}), kvSet('manual', b.manual ?? {}), kvSet('rejects', b.rejects ?? {}), kvSet('confirmed', b.confirmed ?? {}), kvSet('off', b.off ?? []), kvSet('report', b.report ?? {})]);
  await Promise.all([loadWatch(), loadManual(), loadRejects()]);
  book.off = new Set(b.off ?? []);
  book.asked.clear();
  book.replace(b.items);
  if (b.added?.length === book.n) book.added = [...b.added];
  for (const k of READ) {
    const l = b.links?.[k];
    // A shelf read anew from nothing meanwhile has other places
    if (l && l.at.length === book.n && l.at.every((a) => a < book.shelves[k].n)) {
      if (b.match !== MATCH_VERSION && !SOURCES[k]!.codes) l.at.forEach((a, i) => { if (a < 0) l.tried[i] = 0; });
      book.links[k] = l;
    }
  }
  book.logs = b.logs ?? [];
  await book.stock(b.items, b.qty);
  await Promise.all([book.saveList(), book.saveLinks(), catSet('logs', book.logs), catSet('last-list', { file: '', items: b.items, qty: b.qty })]);
  await book.loadOwn(true);
  book.count();
}
const EMPTY = (): Bundle => ({ items: [], qty: null, own: '', vat: false, phone: {}, manual: {}, rejects: {}, confirmed: {}, off: [], report: {} });

export async function loadProjects(): Promise<void> {
  saved = (await catGet<Saved>('projects')) ?? saved;
  if (!saved.opening) return;
  await unpack((await catGet<Bundle>(`project:${saved.current}`)) ?? EMPTY());
  await keep({ opening: false });
}
/** The update must be at rest: the caller sees to it. */
export async function openProject(id: string): Promise<void> {
  if (id === saved.current) return;
  if (!saved.list.some((p) => p.id === id)) throw new Error('القائمة غير موجودة');
  const next = (await catGet<Bundle>(`project:${id}`)) ?? EMPTY();
  await catSet(`project:${saved.current}`, await pack(true));
  // From here on the old list is safe under its own name; closed half way, the new one is opened again
  await keep({ current: id, opening: true, list: saved.list.map((p) => (p.id === saved.current ? { ...p, total: book.n, at: new Date().toISOString() } : p)) });
  await unpack(next);
  await keep({ opening: false });
  await catDelete(`project:${id}`);
}
const fresh = (): string => String(Math.max(0, ...saved.list.map((p) => Number(p.id))) + 1);
export async function newProject(name: unknown): Promise<string> {
  const id = fresh();
  const p = { id, name: cleanName(name), total: 0, at: new Date().toISOString() };
  await catSet(`project:${id}`, { ...EMPTY(), report: { ...(await reportSet()), client: p.name } });
  await keep({ list: [...saved.list, p] });
  return id;
}
export const renameProject = (id: string, name: unknown): Promise<void> => { const n = cleanName(name); return keep({ list: saved.list.map((p) => (p.id === id ? { ...p, name: n } : p)) }); };
export async function dropProject(id: string): Promise<void> {
  if (id === saved.current) throw new Error('افتح قائمة أخرى أولاً، ثم احذف هذه');
  await keep({ list: saved.list.filter((p) => p.id !== id) });
  await catDelete(`project:${id}`);
}
export async function forgetProjects(): Promise<void> {
  const old = saved.list;
  await keep({ current: '1', list: [{ id: '1', name: 'قائمتي', total: 0, at: '' }], opening: false });
  await Promise.all(old.map((p) => catDelete(`project:${p.id}`)));
  await kvSet('report', {});
}

// --- the backup file ------------------------------------------------------------------------------------------
interface Backup { app: 'rasad'; v: 1; at: string; lists: { name: string; data: Bundle }[] }
export async function backup(): Promise<Blob> {
  const lists: Backup['lists'] = [];
  for (const p of saved.list) {
    const { links: _l, logs: _g, added: _a, ...data } = p.id === saved.current ? await pack(false) : ((await catGet<Bundle>(`project:${p.id}`)) ?? EMPTY());
    lists.push({ name: p.name, data });
  }
  return new Blob([gzipSync(strToU8(JSON.stringify({ app: 'rasad', v: 1, at: new Date().toISOString(), lists } satisfies Backup)), { level: 6 }) as Uint8Array<ArrayBuffer>], { type: 'application/gzip' });
}
/** Every list in the file comes in beside those here; nothing on the phone is written over. */
export async function restore(file: Blob): Promise<number> {
  let b: Backup;
  try { b = JSON.parse(strFromU8(gunzipSync(new Uint8Array(await file.arrayBuffer())))) as Backup; } catch { throw new Error('هذا ليس ملف نسخة احتياطية من رصد'); }
  if (b?.app !== 'rasad' || !Array.isArray(b.lists) || !b.lists.every((l) => Array.isArray(l?.data?.items))) throw new Error('هذا ليس ملف نسخة احتياطية من رصد');
  const names = new Set(saved.list.map((p) => p.name));
  for (const l of b.lists) {
    if (!l.data.items.length) continue;
    const id = fresh();
    let name = cleanName(l.name);
    if (names.has(name)) name = cleanName(`${name.slice(0, 34)} (${String(b.at).slice(0, 10)})`);
    names.add(name);
    const { links: _l, logs: _g, added: _a, ...data } = l.data;
    await catSet(`project:${id}`, { ...EMPTY(), ...data });
    await keep({ list: [...saved.list, { id, name, total: data.items.length, at: new Date().toISOString() }] });
  }
  return b.lists.filter((l) => l.data.items.length).length;
}
