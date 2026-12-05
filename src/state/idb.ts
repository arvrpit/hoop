// This browser's saved data (IndexedDB, database "hoop"): finished product pieces for the shelf
// ("pieces", by id) and the learning game's progress ("progress", one record per pattern).
// Version 2 added "progress"; opening creates whichever stores are missing.
const DB_NAME = 'hoop';
const VERSION = 2;
const STORES: Record<string, string> = { pieces: 'id', progress: 'patternId' };

let dbPromise: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('no IndexedDB'));
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      for (const [name, keyPath] of Object.entries(STORES))
        if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name, { keyPath });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB failed to open'));
  });
  dbPromise.catch(() => (dbPromise = null));
  return dbPromise;
}

/** One request against one store. Rejects if storage is unavailable (private window, blocked). */
export async function idb<T>(
  store: keyof typeof STORES & string,
  mode: IDBTransactionMode,
  f: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const req = f(d.transaction(store, mode).objectStore(store));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}
