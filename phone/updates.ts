import { App as NativeApp } from '@capacitor/app';
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import { toast } from './toast';

/**
 * Over-the-air updates: every push publishes a web bundle; the app downloads it silently and
 * switches to it. A bundle that fails to start is rolled back by the native layer.
 */
export const BUILD: number = Number(import.meta.env.VITE_BUILD || 0);
/** V2 split off after build 24 of the original app; its own versions count from there. */
const label = (build: number): string => `2.0.${Math.max(0, build - 24)}`;
export const APP_VERSION = label(BUILD);
/** One manifest per repository that can publish (AI Studio project, phone layer); the newest wins. */
const MANIFEST_URLS: string[] = (import.meta.env.VITE_OTA_MANIFESTS || '').split(',').filter(Boolean);
const PENDING_KEY = 'rasad.pendingBundle';
const TRIES_KEY = 'rasad.updateTries';
const SEEN_KEY = 'rasad.seenBuild';
const RECHECK_MS = 30 * 60 * 1000;

interface Manifest {
  build: number;
  url: string;
  checksum: string;
  /** Lowest APK versionCode able to run this bundle (raised only when native code changes) */
  minApk: number;
}

const ls = {
  get: (k: string): string | null => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string | null): void => {
    try {
      if (v === null) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    } catch {
      // ignore
    }
  },
};

async function readManifest(base: string): Promise<Manifest | null> {
  try {
    const res = await CapacitorHttp.get({ url: `${base}?t=${Date.now()}`, connectTimeout: 8000, readTimeout: 8000 });
    const m = (typeof res.data === 'string' ? JSON.parse(res.data) : res.data) as Manifest;
    return res.status === 200 && m.build > 0 ? m : null;
  } catch {
    return null;
  }
}

/** Choosing a file also sends the app to the background for a moment: not the time to start it anew. */
let pickedAt = 0;

export function startUpdates(ready: Promise<void>): void {
  if (!Capacitor.isNativePlatform()) return;

  // Only a bundle whose engine really started counts as healthy
  void ready.then(async () => {
    await CapacitorUpdater.notifyAppReady();
    const seen = Number(ls.get(SEEN_KEY) || 0);
    if (seen && seen < BUILD) setTimeout(() => toast(`تم تحديث التطبيق تلقائياً إلى الإصدار ${APP_VERSION}`), 1200);
    ls.set(SEEN_KEY, String(BUILD));
  }).catch(() => undefined);
  if (MANIFEST_URLS.length === 0) return;

  addEventListener('click', (e) => { if ((e.target as Element | null)?.matches?.('input[type=file]')) pickedAt = Date.now(); }, true);
  let busy = false;
  let lastCheck = 0;
  const launchedAt = Date.now();

  const applyPending = async (): Promise<void> => {
    const raw = ls.get(PENDING_KEY);
    if (!raw) return;
    const { id, build } = JSON.parse(raw) as { id: string; build: number };
    ls.set(PENDING_KEY, null);
    if (build > BUILD) await CapacitorUpdater.set({ id }); // reloads the app
  };

  const check = async (): Promise<void> => {
    if (busy || Date.now() - lastCheck < 60_000) return;
    busy = true;
    lastCheck = Date.now();
    try {
      const found = await Promise.all(MANIFEST_URLS.map(readManifest));
      const m = found.filter((x) => x !== null).sort((a, b) => b.build - a.build)[0];
      if (!m || !(m.build > BUILD)) return;
      if (Number((await NativeApp.getInfo()).build) < m.minApk) {
        toast('يوجد إصدار جديد يحتاج تثبيت ملف APK جديد');
        return;
      }
      const [triedBuild, tries] = (ls.get(TRIES_KEY) || '0:0').split(':').map(Number);
      const attempt = triedBuild === m.build ? tries + 1 : 1;
      if (attempt > 3) return; // this bundle keeps failing on this phone; wait for the next one
      const bundle = await CapacitorUpdater.download({
        url: m.url,
        version: `2.0.${m.build}-${attempt}`,
        checksum: m.checksum,
      });
      ls.set(TRIES_KEY, `${m.build}:${attempt}`);
      ls.set(PENDING_KEY, JSON.stringify({ id: bundle.id, build: m.build }));
      // Right after launch: switch now. Later on: never reload under the user's fingers.
      const fresh = Date.now() - launchedAt < 25_000;
      // Reading shops and finding names carry on after it, so a running update is no reason to wait
      if (fresh || document.visibilityState !== 'visible') await applyPending();
      else toast(`نزل الإصدار ${label(m.build)} وسيُطبَّق عند الفتح القادم`);
    } catch (e) {
      console.warn('update check failed', e);
    } finally {
      busy = false;
    }
  };

  void applyPending().catch(() => undefined).then(check);
  setInterval(() => {
    if (Date.now() - lastCheck > RECHECK_MS) void check();
  }, 20_000);
  void NativeApp.addListener('resume', () => void check());
  void NativeApp.addListener('pause', () => {
    if (ls.get(PENDING_KEY) && Date.now() - pickedAt > 5000) void applyPending();
  });
}
