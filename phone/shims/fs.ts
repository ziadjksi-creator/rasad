/** Synchronous in-memory disk, loaded from IndexedDB before the server starts and saved back lazily. */
import { kvSet, kvDelete } from '../storage';

const files = new Map<string, string>();
const dirs = new Set<string>();
const dirty = new Set<string>();
let timer: ReturnType<typeof setTimeout> | null = null;

export const norm = (p: unknown): string => String(p).replace(/^\/app\/?/, '').replace(/^\.\//, '').replace(/\/+/g, '/').replace(/\/$/, '');
export const preload = (path: string, text: string): void => void files.set(path, text);

export async function flush(): Promise<void> {
  if (timer) clearTimeout(timer);
  timer = null;
  const batch = [...dirty];
  dirty.clear();
  await Promise.all(batch.map((p) => (files.has(p) ? kvSet(`file:${p}`, files.get(p)) : kvDelete(`file:${p}`))));
}
function touch(p: string): void {
  if (p.endsWith('.tmp')) return;
  dirty.add(p);
  timer ??= setTimeout(() => void flush().catch((e) => console.error('save failed', e)), 1500);
}
const missing = (p: string): Error => Object.assign(new Error(`ENOENT: no such file, open '${p}'`), { code: 'ENOENT' });

export const existsSync = (p: unknown): boolean => files.has(norm(p)) || dirs.has(norm(p));
export const readFileSync = (p: unknown, _enc?: unknown): string => {
  const v = files.get(norm(p));
  if (v === undefined) throw missing(norm(p));
  return v;
};
export const writeFileSync = (p: unknown, data: unknown): void => {
  files.set(norm(p), String(data));
  touch(norm(p));
};
export const appendFileSync = (p: unknown, data: unknown): void => writeFileSync(p, (files.get(norm(p)) || '') + String(data));
export const renameSync = (a: unknown, b: unknown): void => {
  const v = readFileSync(a);
  files.delete(norm(a));
  touch(norm(a));
  files.set(norm(b), v);
  touch(norm(b));
};
export const unlinkSync = (p: unknown): void => {
  if (!files.delete(norm(p))) throw missing(norm(p));
  touch(norm(p));
};
export const rmSync = (p: unknown): void => {
  if (files.delete(norm(p))) touch(norm(p));
};
export const copyFileSync = (a: unknown, b: unknown): void => writeFileSync(b, readFileSync(a));
export const mkdirSync = (p: unknown): void => void dirs.add(norm(p));
export const readdirSync = (p: unknown): string[] => {
  const d = norm(p) ? `${norm(p)}/` : '';
  return [...new Set([...files.keys()].filter((f) => f.startsWith(d)).map((f) => f.slice(d.length).split('/')[0]))];
};
export const statSync = (p: unknown) => ({ size: readFileSync(p).length, mtimeMs: Date.now(), isFile: () => true, isDirectory: () => false });
export const promises = {
  readFile: async (p: unknown, e?: unknown) => readFileSync(p, e),
  writeFile: async (p: unknown, d: unknown) => writeFileSync(p, d),
  rename: async (a: unknown, b: unknown) => renameSync(a, b),
  unlink: async (p: unknown) => unlinkSync(p),
  mkdir: async (p: unknown) => mkdirSync(p),
  access: async (p: unknown) => void readFileSync(p),
};
export const { readFile, writeFile, rename, unlink, mkdir, access } = promises;
export default {
  existsSync, readFileSync, writeFileSync, appendFileSync, renameSync, unlinkSync, rmSync, copyFileSync,
  mkdirSync, readdirSync, statSync, promises, ...promises,
};
