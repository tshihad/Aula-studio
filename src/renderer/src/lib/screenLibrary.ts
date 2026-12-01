// SPDX-FileCopyrightText: 2026 tshihad
// SPDX-License-Identifier: MIT
// Saved screen images/GIFs (IndexedDB, so it works in the desktop app and the browser).
// The keyboard cannot send its picture back, so the only way to get a screen back later
// (including the "normal" one) is to keep the original file here and upload it again.
import type { Fit } from './image';

export interface ScreenEntry {
  id: string;
  modelId: string;
  name: string;
  type: string;
  file: Blob;
  fit: Fit;
  /** First frame as a data URL, for the library grid. */
  thumb: string;
  frames: number;
  addedAt: number;
  /** The screen "Reset to normal screen" restores. At most one per model. */
  isNormal?: boolean;
  /** The entry that was uploaded last. */
  lastUploaded?: number;
}

const DB = 'aula-studio';
const STORE = 'screens';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE, { keyPath: 'id' }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => { db.close(); resolve(req ? req.result : undefined); };
    t.onerror = () => { db.close(); reject(t.error); };
  });
}

export async function listScreens(modelId: string): Promise<ScreenEntry[]> {
  const all = (await tx<ScreenEntry[]>('readonly', (s) => s.getAll())) ?? [];
  return all.filter((e) => e.modelId === modelId).sort((a, b) => Number(!!b.isNormal) - Number(!!a.isNormal) || b.addedAt - a.addedAt);
}

export async function saveScreen(e: ScreenEntry): Promise<void> {
  await tx('readwrite', (s) => s.put(e));
}

export async function removeScreen(id: string): Promise<void> {
  await tx('readwrite', (s) => s.delete(id));
}

/** Marks `id` as the normal screen for its model (clears the mark on the others). `null` clears it. */
export async function setNormalScreen(modelId: string, id: string | null): Promise<void> {
  for (const e of await listScreens(modelId)) {
    const want = e.id === id;
    if (!!e.isNormal !== want) await saveScreen({ ...e, isNormal: want });
  }
}

export const newId = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
