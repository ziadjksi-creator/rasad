/** The daily update with the app closed: Android's own scheduler, reached through a small native plugin (PriceJob.java). */
import { Capacitor, registerPlugin } from '@capacitor/core';
import type { Auto } from './engine/auto';

interface PriceJob { plan(o: { every: string; at: string; wifi: boolean }): Promise<void>; finished(o: { reached: string[] }): Promise<void>; allowNotices(): Promise<void> }
const has = Capacitor.isPluginAvailable('PriceJob');
const plugin = has ? registerPlugin<PriceJob>('PriceJob') : null;
/** False on an APK from before 2.0.9: it has no such part. */
export const background = (): boolean => has;
/** The hour came while the app was still open behind others: Android asks this very page. */
export function answerJob(work: () => Promise<string[]>): void {
  (window as unknown as Record<string, unknown>).__rasadDue = () => void work().catch(() => []).then((reached) => plugin?.finished({ reached }));
}
/** Asked once he sets a price to wait for; an older APK has no such thing. */
export const allowNotices = (): void => void plugin?.allowNotices().catch(() => undefined);
export async function planJob(a: Auto): Promise<void> {
  await plugin?.plan({ every: a.every, at: a.at, wifi: a.wifi }).catch((e: unknown) => console.warn('daily job not planned', e));
}
