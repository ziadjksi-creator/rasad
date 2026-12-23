/** Reads the user's file away from both the screen and the engine. */
import { catSet } from '../storage';
import { parseFile } from './parse-list';

self.onmessage = async (ev: MessageEvent<File>) => {
  const post = (m: { share?: number; done?: boolean; error?: string }): void => (self as unknown as Worker).postMessage(m);
  try {
    let last = 0;
    await catSet('incoming', await parseFile(ev.data, (share) => { if (share - last > 0.02) post({ share: (last = share) }); }));
    post({ done: true });
  } catch (e) {
    post({ error: e instanceof Error ? e.message : String(e) });
  }
};
