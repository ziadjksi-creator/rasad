/** Barcode decoding off the UI thread, so the camera picture never stutters. */
import { prepareZXingModule, readBarcodes, type ReaderOptions } from 'zxing-wasm/reader';
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';

const loaded = prepareZXingModule({
  overrides: { locateFile: (p: string, prefix: string) => (p.endsWith('.wasm') ? wasmUrl : prefix + p) },
  fireImmediately: true,
});

const FAST: ReaderOptions = { formats: ['EAN-13', 'UPC-A', 'EAN-8'], tryHarder: false, tryRotate: false, tryInvert: false, tryDownscale: false, maxNumberOfSymbols: 1 };
/** Slower pass for blurred, tilted or tiny codes, and the rarer formats. */
const DEEP: ReaderOptions = { formats: ['EAN-13', 'UPC-A', 'EAN-8', 'UPC-E', 'Code128'], tryHarder: true, tryRotate: true, tryInvert: false, maxNumberOfSymbols: 1 };

export interface DecodeRequest { image: ImageData; deep: boolean }
export interface DecodeReply { text: string; format: string }

self.onmessage = async (ev: MessageEvent<DecodeRequest>) => {
  await loaded;
  const found = await readBarcodes(ev.data.image, ev.data.deep ? DEEP : FAST).catch(() => []);
  const hit = found.find((f) => f.isValid);
  (self as unknown as Worker).postMessage({ text: hit?.text.trim() || '', format: String(hit?.format || '') } satisfies DecodeReply);
};
