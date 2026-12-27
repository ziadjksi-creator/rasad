/** The built app in a phone-sized Chromium, with the stand-in shops behind it. */
import { createServer } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import type { Shops } from './shops';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');

const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.wasm': 'application/wasm' };
const PORT = 4599;
export async function openApp(shops: Shops, before?: (ctx: any) => Promise<void>) {
  const srv = createServer((q, r) => {
    const f = path.join('dist-mobile', q.url === '/' ? 'index.html' : decodeURIComponent(q.url!.split('?')[0]));
    if (!fs.existsSync(f)) return void r.writeHead(404).end();
    r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }).end(fs.readFileSync(f));
  }).listen(PORT);
  const shots = process.env.SHOTS || '/tmp/shots';
  fs.mkdirSync(shots, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=' + path.resolve('test/barcode.mjpeg')] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, acceptDownloads: true, permissions: ['camera'], timezoneId: 'Asia/Riyadh', locale: 'ar-SA' });
  const errors: string[] = [];
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await ctx.route((u: URL) => u.port !== String(PORT), async (route: any) => {
    const rq = route.request();
    if (rq.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const a = shops.answer(rq.url(), rq.postData());
    if (shops.slow) await new Promise((r) => setTimeout(r, shops.slow));
    return a ? route.fulfill({ status: a.status, contentType: 'application/json', body: a.body, headers: cors }) : route.abort();
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e: Error) => errors.push(e.message));
  page.on('console', (m: any) => m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text()) && errors.push(m.text()));
  await before?.(ctx);
  await page.goto(`http://localhost:${PORT}/`);
  if (!before) await page.waitForFunction(() => Boolean((window as any).__rasadAsk), undefined, { timeout: 30_000 });
  const ask = async (p: string, body?: unknown): Promise<any> => {
    const r = await page.evaluate(([p, body]: [string, unknown]) => (window as any).__rasadAsk(body === undefined ? 'GET' : 'POST', p, body), [p, body]);
    if (r.status !== 200) throw new Error(`${p}: ${r.body?.error}`);
    return r.body;
  };
  return {
    page, errors, ask, shops,
    shot: (n: string) => page.screenshot({ path: `${shots}/${n}.png` }),
    back: () => page.evaluate(() => (window as any).__rasadBack()),
    /** the update that is running, or about to */
    async settled(seconds = 60): Promise<any> {
      let calm = 0;
      for (let i = 0; i < seconds * 5; i++) {
        const { status } = await ask('/api/status');
        calm = status.running ? 0 : calm + 1;
        if (calm > 3 && status.done) return status;
        await page.waitForTimeout(200);
      }
      throw new Error('the update did not end');
    },
    close: async () => { await browser.close(); srv.close(); },
  };
}
