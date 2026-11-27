// SPDX-FileCopyrightText: 2026 tshihad
// SPDX-License-Identifier: MIT
// The contract between the UI and whatever runs the drivers.
//   Desktop (Electron): implemented in the preload script, forwarding over IPC to the main process.
//   Web (Chrome/Edge):  implemented in-page on top of WebHID (src/renderer/src/lib/webApi.ts).
import type { DeviceStatus, LogEntry } from './types';

export interface DeviceApi {
  /** 'desktop' or 'web' — the UI uses this for small differences (e.g. the Connect button). */
  readonly platform: 'desktop' | 'web';
  /** Host OS as reported by the shell, for help texts. */
  readonly os: string;
  /** Web only: asks the browser for permission to talk to a keyboard (must run from a click). */
  requestAccess?(): Promise<void>;
  list(): Promise<DeviceStatus[]>;
  rescan(): Promise<DeviceStatus[]>;
  call<T = unknown>(key: string, method: string, ...args: unknown[]): Promise<T>;
  onDevices(cb: (d: DeviceStatus[]) => void): () => void;
  onLog(cb: (e: LogEntry) => void): () => void;
  onProgress(cb: (p: { key: string; task: 'screen'; done: number; total: number }) => void): () => void;
}

export const IPC = {
  list: 'aula:list',
  rescan: 'aula:rescan',
  call: 'aula:call',
  devices: 'aula:devices',
  log: 'aula:log',
  progress: 'aula:progress',
} as const;
