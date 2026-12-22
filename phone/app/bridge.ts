/** Talks to the AI Studio UI from outside, through what a person would touch. */
import { Share } from '@capacitor/share';
import { useEffect, useRef } from 'react';
import { canShare } from '../share';
import { toast } from '../toast';
import { pushLayer } from './layers';

export const STORES: Record<string, { name: string; color: string }> = {
  daralamirat: { name: 'دار الأميرات', color: '#0D9488' },
  niceone: { name: 'نايس ون', color: '#1D4ED8' },
  nahdi: { name: 'النهدي', color: '#16A34A' },
  careoutlet: { name: 'أوت لت العناية', color: '#B45309' },
  dawaa: { name: 'الدواء', color: '#0E7490' },
  whites: { name: 'وايتس', color: '#DB2777' },
  united: { name: 'المتحدة', color: '#7C3AED' },
};
export const storeName = (k: string): string => STORES[k]?.name || k;
/** A store's tile letter. */
export const storeLetter = (k: string): string => ({ careoutlet: 'أ', dawaa: 'ص', united: 'م', nahdi: 'ه' } as Record<string, string>)[k] || storeName(k).replace(/^ال/, '')[0];
export const sar = (n: number): string => n.toFixed(2);

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(path, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await r.json();
  if (!r.ok) throw new Error(json.error || 'حدث خطأ');
  return json as T;
}

export const buzz = (pattern: number | number[] = 12): void => void navigator.vibrate?.(pattern);

export function useLayer(close: () => void): void {
  const ref = useRef(close);
  ref.current = close;
  useEffect(() => pushLayer(() => ref.current()), []);
}

export const navButtons = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('aside nav button')];
/** The highlighted tab is the one styled differently from all the others. */
export function activeTab(): number {
  const b = navButtons();
  return b.findIndex((x) => b.filter((y) => y.className === x.className).length === 1);
}
export const drawerOpen = (): boolean => Boolean(document.querySelector('[aria-label="إغلاق النافذة"]'));
export const closeDrawer = (): void => document.querySelector<HTMLElement>('[aria-label="إغلاق النافذة"]')?.click();
export function drawerProductId(): string | null {
  const aside = document.querySelector('[aria-label="إغلاق النافذة"]')?.parentElement?.querySelector('aside');
  const id = aside?.querySelector('.font-mono')?.textContent?.trim() || '';
  return /^[\w-]{4,64}$/.test(id) ? id : null;
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function find<T extends Element>(get: () => T | null | undefined, ms = 2500): Promise<T | null> {
  for (let i = 0; i < ms / 50; i++) {
    const el = get();
    if (el) return el;
    await pause(50);
  }
  return null;
}
const type = (el: HTMLInputElement | HTMLTextAreaElement, value: string): void => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
};
const button = (re: RegExp) => [...document.querySelectorAll<HTMLButtonElement>('main button')].find((b) => re.test(b.textContent || ''));

export async function goHome(): Promise<void> {
  if (activeTab() !== 0) navButtons()[0]?.click();
  await pause(60);
}

/** Uses the app's own search box, so its list and counters stay in step. */
export async function lookup(code: string): Promise<void> {
  await goHome();
  const input = await find(() => document.querySelector<HTMLInputElement>('main input[aria-label="باركود صنف واحد"]'));
  if (!input?.form) return toast('تعذر فتح خانة البحث');
  type(input, code);
  await pause(80);
  input.form.requestSubmit();
}

export async function lookupMany(codes: string[]): Promise<void> {
  if (codes.length === 1) return lookup(codes[0]);
  await goHome();
  if (!document.querySelector('main textarea')) button(/باركودات يدوي/)?.click();
  const area = await find(() => document.querySelector<HTMLTextAreaElement>('main textarea'));
  if (!area) return toast('تعذر فتح خانة الباركودات');
  type(area, codes.join('\n'));
  const go = await find(() => {
    const b = button(/ابدأ فحص/);
    return b && !b.disabled ? b : null;
  });
  if (go) go.click();
  else toast('لم يبدأ الفحص، اضغط "ابدأ فحص المجموعة"');
}

export async function pickExcel(): Promise<void> {
  await goHome();
  const input = await find(() => document.querySelector<HTMLInputElement>('main input[type=file]'));
  input?.click();
}
export async function pasteCodes(): Promise<void> {
  await goHome();
  if (!document.querySelector('main textarea')) button(/باركودات يدوي/)?.click();
  const area = await find(() => document.querySelector<HTMLTextAreaElement>('main textarea'));
  area?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  area?.focus();
}

export async function shareText(text: string): Promise<void> {
  if (canShare()) await Share.share({ text, dialogTitle: 'مشاركة الأسعار' }).catch(() => undefined);
  else await navigator.clipboard?.writeText(text).then(() => toast('تم نسخ الأسعار')).catch(() => undefined);
}
