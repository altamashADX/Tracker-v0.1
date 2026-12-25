import { COLLECTIONS, DEFAULT_SETTINGS, type Base, type CollectionName, type Collections, type Data } from '../domain/types';

export type Op =
  | { c: CollectionName; put: Base }
  | { c: CollectionName; del: string };

const DB_NAME = 'tracker';
const DB_VERSION = 1;
let db: IDBDatabase;
let data: Data = empty();
let undoStack: { label: string; ops: Op[] }[] = [];
const listeners = new Set<() => void>();

function empty(): Data { return Object.fromEntries(COLLECTIONS.map(c => [c, []])) as unknown as Data; }
export const uid = () => crypto.randomUUID();
export const getData = () => data;
export const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
const emit = () => { data = { ...data }; listeners.forEach(f => f()); };
const req = <T>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export async function openStore(name = DB_NAME) {
  db?.close();
  const open = indexedDB.open(name, DB_VERSION);
  open.onupgradeneeded = () => {
    // Versioned migrations: add `if (oldVersion < n)` steps here; never drop user stores.
    for (const c of COLLECTIONS) if (!open.result.objectStoreNames.contains(c)) open.result.createObjectStore(c, { keyPath: 'id' });
  };
  db = await req(open);
  db.onversionchange = () => db.close();
  await reload();
}

async function reload() {
  const tx = db.transaction(COLLECTIONS, 'readonly');
  const next = empty();
  await Promise.all(COLLECTIONS.map(async c => { (next[c] as unknown[]) = await req(tx.objectStore(c).getAll()); }));
  if (!next.settings.length) {
    const t = new Date().toISOString();
    const s = { ...DEFAULT_SETTINGS, id: 'settings', createdAt: t, updatedAt: t, rev: 1 };
    next.settings = [s];
    await write([{ c: 'settings', put: s }]);
  }
  data = next;
  emit();
}

/** One atomic IndexedDB transaction: all ops are stored or none are. */
function write(ops: Op[]) {
  return new Promise<void>((res, rej) => {
    const tx = db.transaction([...new Set(ops.map(o => o.c))], 'readwrite');
    tx.oncomplete = () => res();
    tx.onerror = tx.onabort = () => rej(tx.error ?? new Error('Storage write failed'));
    for (const o of ops) 'put' in o ? tx.objectStore(o.c).put(o.put) : tx.objectStore(o.c).delete(o.del);
  });
}

function apply(ops: Op[]) {
  for (const o of ops) {
    const list = data[o.c] as Base[];
    const id = 'put' in o ? o.put.id : o.del;
    const rest = list.filter(r => r.id !== id);
    (data[o.c] as Base[]) = 'put' in o ? [...rest, o.put] : rest;
  }
}

let queue: Promise<unknown> = Promise.resolve();
export function commit(label: string, ops: Op[], opts: { actor?: 'user' | 'system' | 'ai'; undoable?: boolean } = {}) {
  const run = async () => {
    if (!ops.length) return;
    const now = new Date().toISOString();
    const inverse: Op[] = ops.map(o => {
      const id = 'put' in o ? o.put.id : o.del;
      const prev = (data[o.c] as Base[]).find(r => r.id === id);
      return prev ? { c: o.c, put: prev } : { c: o.c, del: id };
    });
    const stamped = ops.map(o => {
      if (!('put' in o)) return o;
      const prev = (data[o.c] as Base[]).find(r => r.id === o.put.id);
      return { c: o.c, put: { ...o.put, updatedAt: now, rev: (prev?.rev ?? 0) + 1 } };
    });
    const all = [...stamped];
    if (opts.undoable !== false) all.push({ c: 'audit', put: { id: uid(), createdAt: now, updatedAt: now, rev: 1, actor: opts.actor ?? 'user', action: label } as Base });
    await write(all);
    apply(all);
    if (opts.undoable !== false) undoStack = [...undoStack.slice(-29), { label, ops: inverse.reverse() }];
    emit();
  };
  const p = queue.then(run);
  queue = p.catch(() => {});
  return p;
}

export async function undo() {
  const last = undoStack.pop();
  if (!last) return;
  await commit(`Undo: ${last.label}`, last.ops, { undoable: false });
  return last.label;
}

export async function replaceAll(next: Data) {
  await new Promise<void>((res, rej) => {
    const tx = db.transaction(COLLECTIONS, 'readwrite');
    tx.oncomplete = () => res();
    tx.onerror = tx.onabort = () => rej(tx.error ?? new Error('Restore failed'));
    for (const c of COLLECTIONS) {
      const s = tx.objectStore(c);
      s.clear();
      for (const r of next[c]) s.put(r);
    }
  });
  undoStack = [];
  await reload();
}

export function rec<T extends Base>(fields: Omit<T, keyof Base>): T {
  const t = new Date().toISOString();
  return { id: uid(), createdAt: t, updatedAt: t, rev: 1, ...fields } as unknown as T;
}
export const find = <K extends CollectionName>(c: K, id?: string) => (data[c] as Collections[K][]).find(r => r.id === id);
export const settings = () => data.settings[0];
