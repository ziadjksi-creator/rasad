/** What every screen uses: questions to the engine, numbers and dates as he reads them, small habits of the phone. */
import { Share } from '@capacitor/share';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Snapshot } from '../engine/api';
import type { Kpis } from '../engine/book';
import { ask, sinceTouch } from '../net';
import { canShare, shareBlob } from '../share';
import { toast } from '../toast';
import type { ProductPriceRecord, ProductItem } from '../types';
import { pushLayer } from './layers';

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const r = await ask(body === undefined ? 'GET' : 'POST', path, body);
  if (r.status !== 200) throw new Error((r.body as { error?: string })?.error || 'حدث خطأ');
  // Something was changed: the header and the counters should not wait for their next turn
  if (body !== undefined && path !== '/api/list') dispatchEvent(new Event('rasad:poke'));
  return r.body as T;
}
export interface Row { product: ProductItem; record: ProductPriceRecord | null; own: number | null; qty: number | null }

export const sar = (n: number): string => n.toFixed(2);
export const num = (n: number): string => n.toLocaleString('en');
export const pct = (p: number): string => `${(Math.abs(p) * 100).toFixed(Math.abs(p) < 0.1 ? 1 : 0)}%`;
export const digits = (t: string): string => t.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace('٫', '.');
const AR = 'ar-SA-u-ca-gregory-nu-latn';
export const clock = (iso: string): string => new Date(iso).toLocaleTimeString(AR, { hour: 'numeric', minute: '2-digit' });
export const day = (iso: string): string => new Date(iso).toLocaleDateString(AR, { day: 'numeric', month: 'long' });
/** "اليوم 6:02 ص", "أمس 6:02 ص", "18 ديسمبر" */
export function when(iso: string): string {
  const midnight = (d: Date): number => new Date(d).setHours(0, 0, 0, 0);
  const days = Math.round((midnight(new Date()) - midnight(new Date(iso))) / 86400_000);
  return days === 0 ? `اليوم ${clock(iso)}` : days === 1 ? `أمس ${clock(iso)}` : days === -1 ? `غداً ${clock(iso)}` : `${day(iso)} ${clock(iso)}`;
}
export function ago(t: string): string {
  const m = Math.round((Date.now() - Date.parse(t)) / 60000);
  const f = new Intl.RelativeTimeFormat('ar-EG-u-nu-latn', { numeric: 'auto' });
  return m < 1 ? 'الآن' : m < 60 ? f.format(-m, 'minute') : m < 1440 ? f.format(-Math.round(m / 60), 'hour') : f.format(-Math.round(m / 1440), 'day');
}

export const buzz = (pattern: number | number[] = 12): void => void navigator.vibrate?.(pattern);
export function useLayer(close: () => void, on = true): void {
  const ref = useRef(close);
  ref.current = close;
  useEffect(() => (on ? pushLayer(() => ref.current()) : undefined), [on]);
}
/** Tells every open screen that something it shows may have changed. */
export const changed = (): void => void dispatchEvent(new Event('rasad:changed'));
export function useChanged(fn: () => void): void {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const f = (): void => ref.current();
    addEventListener('rasad:changed', f);
    return () => removeEventListener('rasad:changed', f);
  }, []);
}

export interface Engine { status: Snapshot | null; kpis: Kpis | null; poke(): void; error: string | null }
/** The engine's state, asked often while it works and rarely while it rests. */
export function useEngine(stock: boolean): Engine {
  const [status, setStatus] = useState<Snapshot | null>(null);
  const [kpis, setKpis] = useState<Kpis | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const seen = useRef(-1);
  const busy = useRef(false);
  const poll = useCallback(async () => {
    clearTimeout(timer.current);
    let wait = 4000;
    try {
      const r = await api<{ status: Snapshot; kpis?: Kpis }>(`/api/status?seq=${seen.current}${stock ? '&stock=1' : ''}`);
      // The progress card leaves the page when an update ends; not while a tap is on its way to what is below it
      const ends = busy.current && !r.status.running && sinceTouch() < 1200;
      if (!ends) { busy.current = r.status.running; setStatus(r.status); }
      if (ends) wait = 1300;
      if (r.kpis) setKpis(r.kpis);
      // Under his finger nothing is redrawn; the next turn will do
      if (seen.current !== r.status.seq && (seen.current < 0 || sinceTouch() > 1200)) { seen.current = r.status.seq; changed(); }
      if (r.status.running) wait = 1500;
    } catch (e) { setError((e as Error).message); }
    clearTimeout(timer.current);
    if (document.visibilityState === 'visible') timer.current = setTimeout(() => void poll(), wait);
  }, [stock]);
  useEffect(() => {
    seen.current = -1;
    void poll();
    const back = (): void => { if (document.visibilityState === 'visible') void poll(); };
    document.addEventListener('visibilitychange', back);
    addEventListener('rasad:poke', back);
    return () => { clearTimeout(timer.current); document.removeEventListener('visibilitychange', back); removeEventListener('rasad:poke', back); };
  }, [poll]);
  return { status, kpis, error, poke: () => void poll() };
}

export async function shareText(text: string): Promise<void> {
  if (canShare()) await Share.share({ text, dialogTitle: 'مشاركة الأسعار' }).catch(() => undefined);
  else await navigator.clipboard?.writeText(text).then(() => toast('تم نسخ الأسعار')).catch(() => undefined);
}
export async function saveFile(name: string, blob: Blob): Promise<void> {
  if (canShare()) return shareBlob(name, blob);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
export async function exportExcel(body: { ids?: string[]; query?: unknown; name?: string }): Promise<void> {
  const r = await ask('POST', '/api/export', body);
  if (!r.blob) throw new Error((r.body as { error?: string })?.error || 'تعذر عمل الملف');
  await saveFile(`rasad-${new Date().toLocaleDateString('en-CA')}.xlsx`, r.blob);
}

/** One shop's whole catalogue. A shop that was only asked about his items is read from end to end first. */
export async function exportShop(store: string): Promise<void> {
  const r = await ask('POST', '/api/shop-export', { store });
  if (!r.blob) throw new Error((r.body as { error?: string })?.error || 'تعذر عمل الملف');
  await saveFile(`rasad-${store}-${new Date().toLocaleDateString('en-CA')}.xlsx`, r.blob);
}

export interface Brought { added: number; total: number; own: number; stock: number; broken: number; odd: number }
/** Reading a file of any size happens in a thread of its own; the engine takes the result from the phone's storage. */
export function readFile(file: File, mode: 'merge' | 'replace', progress: (share: number) => void): Promise<Brought> {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('../engine/import.worker.ts', import.meta.url), { type: 'module' });
    const end = (fn: () => void): void => { w.terminate(); fn(); };
    w.onerror = () => end(() => reject(new Error('تعذرت قراءة الملف')));
    w.onmessage = (e: MessageEvent<{ share?: number; done?: boolean; error?: string }>) => {
      if (e.data.share !== undefined) progress(e.data.share);
      else if (e.data.error) end(() => reject(new Error(e.data.error)));
      else end(() => api<Brought>('/api/import', { from: 'file', mode }).then(resolve, reject));
    };
    w.postMessage(file);
  });
}
