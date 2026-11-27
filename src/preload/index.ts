// SPDX-FileCopyrightText: 2026 tshihad
// SPDX-License-Identifier: MIT
// Exposes the DeviceApi to the renderer as `window.aula`, forwarding to the main process.
import { contextBridge, ipcRenderer } from 'electron';
import type { DeviceApi } from '../core/api';

// Keep in sync with IPC in src/core/api.ts (the sandboxed preload cannot import app modules at runtime).
const IPC = { list: 'aula:list', rescan: 'aula:rescan', call: 'aula:call', devices: 'aula:devices', log: 'aula:log', progress: 'aula:progress' };

const on = <T>(channel: string, cb: (v: T) => void): (() => void) => {
  const h = (_e: unknown, v: T): void => cb(v);
  ipcRenderer.on(channel, h);
  return () => { ipcRenderer.removeListener(channel, h); };
};

const api: DeviceApi = {
  platform: 'desktop',
  os: process.platform,
  list: () => ipcRenderer.invoke(IPC.list),
  rescan: () => ipcRenderer.invoke(IPC.rescan),
  call: (key, method, ...args) => ipcRenderer.invoke(IPC.call, key, method, args),
  onDevices: (cb) => on(IPC.devices, cb),
  onLog: (cb) => on(IPC.log, cb),
  onProgress: (cb) => on(IPC.progress, cb),
};

contextBridge.exposeInMainWorld('aula', api);
