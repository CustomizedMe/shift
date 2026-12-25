/**
 * Tapes: takes kept on this device, so progress can be heard and not only counted.
 * They live in IndexedDB and never leave the browser. The very first take is kept for
 * ever as the "before"; after that, the newest fourteen.
 */
export interface Tape {
  id: string;
  ts: number;
  title: string;
  bpm: number;
  text: string;
  blob: Blob;
}

let dbP: Promise<IDBDatabase | null> | null = null;
function db(): Promise<IDBDatabase | null> {
  return (dbP ??= new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const r = indexedDB.open('shift-tapes', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('tapes', { keyPath: 'id' });
      r.onsuccess = () => resolve(r.result);
      r.onerror = r.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  }));
}

async function op<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  const d = await db();
  if (!d) return null;
  return new Promise((resolve) => {
    try {
      const rq = fn(d.transaction('tapes', mode).objectStore('tapes'));
      rq.onsuccess = () => resolve(rq.result);
      rq.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function allTapes(): Promise<Tape[]> {
  const a = (await op<Tape[]>('readonly', (s) => s.getAll())) ?? [];
  return a.sort((x, y) => x.ts - y.ts);
}

export async function saveTape(t: Tape): Promise<boolean> {
  if ((await op('readwrite', (s) => s.put(t))) == null) return false;
  const all = await allTapes();
  for (let i = 1; i <= all.length - 15; i++) await deleteTape(all[i].id);
  return true;
}

export const deleteTape = (id: string): Promise<unknown> => op('readwrite', (s) => s.delete(id));

export async function clearTapes(): Promise<void> {
  await op('readwrite', (s) => s.clear());
}
