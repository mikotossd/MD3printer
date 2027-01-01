import type { PersistedState } from '../types';

const DB_NAME = 'm3e-monet-lab';
const DB_VERSION = 1;
const STATE_STORE = 'state';
const IMAGE_STORE = 'images';
const STATE_KEY = 'lab';
const PREFS_KEY = 'm3e.lab.prefs.v1';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      if (!('indexedDB' in globalThis)) { reject(new Error('IndexedDB is not available')); return; }
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STATE_STORE)) db.createObjectStore(STATE_STORE);
        if (!db.objectStoreNames.contains(IMAGE_STORE)) db.createObjectStore(IMAGE_STORE);
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => db.close();
        resolve(db);
      };
      request.onerror = () => reject(request.error ?? new Error('Could not open IndexedDB'));
      request.onblocked = () => reject(new Error('IndexedDB is blocked by another tab'));
    }).catch((error) => { dbPromise = null; throw error; });
  }
  return dbPromise!;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB transaction failed'));
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export async function loadPersistedState(): Promise<PersistedState | null> {
  const db = await openDb();
  const transaction = db.transaction(STATE_STORE, 'readonly');
  const result = await requestToPromise(transaction.objectStore(STATE_STORE).get(STATE_KEY) as IDBRequest<PersistedState | undefined>);
  return result ?? null;
}

export async function savePersistedState(state: PersistedState): Promise<void> {
  const db = await openDb();
  const transaction = db.transaction(STATE_STORE, 'readwrite');
  transaction.objectStore(STATE_STORE).put(state, STATE_KEY);
  await transactionDone(transaction);
}

export async function putSourceImage(id: string, blob: Blob): Promise<void> {
  const db = await openDb();
  const transaction = db.transaction(IMAGE_STORE, 'readwrite');
  transaction.objectStore(IMAGE_STORE).put(blob, id);
  await transactionDone(transaction);
}

export async function getSourceImage(id: string): Promise<Blob | null> {
  const db = await openDb();
  const transaction = db.transaction(IMAGE_STORE, 'readonly');
  return (await requestToPromise(transaction.objectStore(IMAGE_STORE).get(id) as IDBRequest<Blob | undefined>)) ?? null;
}

export async function deleteSourceImage(id: string): Promise<void> {
  const db = await openDb();
  const transaction = db.transaction(IMAGE_STORE, 'readwrite');
  transaction.objectStore(IMAGE_STORE).delete(id);
  await transactionDone(transaction);
}

export async function clearPersistedData(): Promise<void> {
  const db = await openDb();
  const transaction = db.transaction([STATE_STORE, IMAGE_STORE], 'readwrite');
  transaction.objectStore(STATE_STORE).clear();
  transaction.objectStore(IMAGE_STORE).clear();
  await transactionDone(transaction);
}

export interface UiPrefs {
  lastIsDark?: boolean;
}

export function loadUiPrefs(): UiPrefs {
  try {
    const parsed = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as UiPrefs;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch { return {}; }
}

export function saveUiPrefs(prefs: UiPrefs): void {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* storage can be full/blocked; not fatal */ }
}
