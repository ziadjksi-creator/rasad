/** Tiny IndexedDB key/value store: all the app's data lives here, on the phone. */
const dbs = new Map<string, Promise<IDBDatabase>>();

function open(name: string): Promise<IDBDatabase> {
  if (!dbs.has(name)) dbs.set(name, new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
  return dbs.get(name)!;
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest, name = 'rasad'): Promise<T> {
  const db = await open(name);
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction('kv', mode);
    const req = fn(tx.objectStore('kv'));
    tx.oncomplete = () => resolve(req.result as T);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export const kvGet = <T>(key: string) => run<T | undefined>('readonly', (s) => s.get(key));
export const kvSet = (key: string, value: unknown) => run<void>('readwrite', (s) => s.put(value, key));
export const kvDelete = (key: string) => run<void>('readwrite', (s) => s.delete(key));

export async function kvAll(): Promise<[string, unknown][]> {
  const [keys, values] = await Promise.all([
    run<IDBValidKey[]>('readonly', (s) => s.getAllKeys()),
    run<unknown[]>('readonly', (s) => s.getAll()),
  ]);
  return keys.map((k, i) => [String(k), values[i]]);
}

/** The user's price list is big and rarely read: kept apart, so starting the app never loads it. */
export const ownGet = <T>(key: string) => run<T | undefined>('readonly', (s) => s.get(key), 'rasad-own');
export const ownSet = (key: string, value: unknown) => run<void>('readwrite', (s) => s.put(value, key), 'rasad-own');

/** The shops' catalogues, the user's list and the links between them. */
const CAT = 'rasad-cat';
export const catGet = <T>(key: string) => run<T | undefined>('readonly', (s) => s.get(key), CAT);
export const catSet = (key: string, value: unknown) => run<void>('readwrite', (s) => s.put(value, key), CAT);
export const catDelete = (key: string) => run<void>('readwrite', (s) => s.delete(key), CAT);
export const catKeys = async (): Promise<string[]> => (await run<IDBValidKey[]>('readonly', (s) => s.getAllKeys(), CAT)).map(String);
/** All or nothing: a phone switched off half way keeps the state before. */
export async function catWrite(put: [string, unknown][], drop: string[] = []): Promise<void> {
  const db = await open(CAT);
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', 'readwrite');
    const s = tx.objectStore('kv');
    for (const [k, v] of put) s.put(v, k);
    for (const k of drop) s.delete(k);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
