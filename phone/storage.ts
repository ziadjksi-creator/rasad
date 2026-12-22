/** Tiny IndexedDB key/value store: all the app's data lives here, on the phone. */
let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('rasad', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await open();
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
