// SPDX-FileCopyrightText: 2026 tshihad
// SPDX-License-Identifier: MIT
// DeviceApi for the browser build: runs the same DeviceManager in-page on top of WebHID.
import type { DeviceApi } from '../../../core/api';
import type { DeviceStatus, LogEntry } from '../../../core/types';
import { DeviceManager } from '../../../core/manager';
import { WebHidBackend, webHidSupported } from '../../../core/transport/webHid';
import { ALL_USB_IDS } from '../../../core/models';

type Progress = { key: string; task: 'screen'; done: number; total: number };

export function createWebApi(): DeviceApi {
  const backend = new WebHidBackend();
  const devSubs = new Set<(d: DeviceStatus[]) => void>();
  const logSubs = new Set<(e: LogEntry) => void>();
  const progSubs = new Set<(p: Progress) => void>();
  const manager = new DeviceManager(backend, {
    onDevices: (d) => devSubs.forEach((cb) => cb(d)),
    onLog: (e) => logSubs.forEach((cb) => cb(e)),
    onProgress: (key, task, done, total) => progSubs.forEach((cb) => cb({ key, task, done, total })),
  });
  const sub = <T>(set: Set<T>, cb: T): (() => void) => { set.add(cb); return () => { set.delete(cb); }; };

  if (webHidSupported()) {
    backend.onChange(() => void manager.scan());
    void manager.scan(); // devices granted in an earlier visit
    setInterval(() => void manager.refresh(), 60_000); // battery
  }

  return {
    platform: 'web',
    os: navigator.userAgent,
    async requestAccess() {
      await backend.requestAccess(ALL_USB_IDS);
      await manager.scan();
    },
    list: async () => manager.devices,
    rescan: async () => { await manager.scan(); return manager.devices; },
    call: <T,>(key: string, method: string, ...args: unknown[]) => manager.call(key, method, args) as Promise<T>,
    onDevices: (cb) => sub(devSubs, cb),
    onLog: (cb) => sub(logSubs, cb),
    onProgress: (cb) => sub(progSubs, cb),
  };
}
