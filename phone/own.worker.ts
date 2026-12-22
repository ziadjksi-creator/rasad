/** Reading a big price list happens here, away from both the screen and the price scan. */
import { parseOwn } from './own-parse';
import { ownSet } from './storage';

self.onmessage = async (ev: MessageEvent<File>) => {
  const reply = (m: { count?: number; error?: string }): void => (self as unknown as Worker).postMessage(m);
  try {
    const data = parseOwn(await ev.data.arrayBuffer(), ev.data.name);
    await ownSet('prices', JSON.stringify(data));
    reply({ count: Object.keys(data.rows).length });
  } catch (e) {
    reply({ error: e instanceof Error ? e.message : String(e) });
  }
};
