export const sep = '/';
export function join(...parts: string[]): string {
  const out: string[] = [];
  for (const s of parts.join('/').split('/')) {
    if (s === '..') out.pop();
    else if (s && s !== '.') out.push(s);
  }
  return (parts[0]?.startsWith('/') ? '/' : '') + out.join('/');
}
export function resolve(...parts: string[]): string {
  const from = parts.map((p) => p.startsWith('/')).lastIndexOf(true);
  return join(...(from >= 0 ? parts.slice(from) : ['/app', ...parts]));
}
export const basename = (p: string, ext = ''): string => {
  const b = p.split('/').pop() || '';
  return ext && b.endsWith(ext) ? b.slice(0, -ext.length) : b;
};
export const dirname = (p: string): string => p.split('/').slice(0, -1).join('/') || '/';
export const extname = (p: string): string => /\.[^./]+$/.exec(p)?.[0] || '';
export const fileURLToPath = (u: string): string => new URL(u).pathname;
export default { sep, join, resolve, basename, dirname, extname };
