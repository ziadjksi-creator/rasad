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
