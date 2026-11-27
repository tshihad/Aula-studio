// SPDX-FileCopyrightText: 2026 tshihad
// SPDX-License-Identifier: MIT
// Discovers supported keyboards on a HidBackend and keeps one driver per attached device.
// Used by the Electron main process, the CLI and the browser build alike.
import type { DeviceStatus, LogEntry } from './types';
import type { HidBackend, HidInfo } from './transport/hid';
import { Aula04Driver } from './drivers/aula04';
import { MODELS } from './models';

export interface ManagerEvents {
  onDevices?: (devices: DeviceStatus[]) => void;
  onLog?: (e: LogEntry) => void;
  onProgress?: (key: string, task: 'screen', done: number, total: number) => void;
}

export class DeviceManager {
  private drivers = new Map<string, Aula04Driver>();
  private scanning: Promise<void> | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private last: DeviceStatus[] = [];

  constructor(readonly backend: HidBackend, private ev: ManagerEvents = {}) {}

  log(dir: LogEntry['dir'], text: string): void {
    this.ev.onLog?.({ t: Date.now(), dir, text });
  }

  get devices(): DeviceStatus[] { return this.last; }

  driver(key: string): Aula04Driver {
    const d = this.drivers.get(key);
    if (!d) throw new Error(`Device ${key} is not connected`);
    return d;
  }

  /** Re-enumerates and attaches new devices / drops vanished ones. Safe to call often. */
  scan(): Promise<void> {
    if (!this.scanning) this.scanning = this.doScan().finally(() => { this.scanning = null; });
    return this.scanning;
  }

  private async doScan(): Promise<void> {
    let all: HidInfo[] = [];
    try { all = await this.backend.list(); } catch (e) { this.log('!', `HID enumeration failed: ${String(e)}`); }
    const present = new Set(all.map((d) => d.id));

    for (const [key, drv] of this.drivers) {
      if (drv.ids.some((id) => !present.has(id))) {
        this.log('i', `${drv.model.name} disconnected`);
        this.drivers.delete(key);
        await drv.close().catch(() => undefined);
      }
    }

    for (const model of MODELS) {
      if ([...this.drivers.values()].some((d) => d.model.id === model.id)) continue;
      const mine = all.filter((d) => model.usb.some((u) => u.vendorId === d.vendorId && u.productId === d.productId));
      if (!mine.length) continue;
      const drv = await Aula04Driver.attach(model, this.backend, mine, {
        log: (dir, text) => this.log(dir, text),
        onProgress: (task, done, total) => this.ev.onProgress?.(`${model.id}`, task, done, total),
      }).catch((e) => { this.log('!', `${model.name}: ${String(e)}`); return null; });
      if (drv) this.drivers.set(drv.key, drv);
    }
    await this.refresh();
  }

  /** Re-reads status (battery) of every device and emits the list. */
  async refresh(): Promise<DeviceStatus[]> {
    const out: DeviceStatus[] = [];
    for (const d of this.drivers.values()) {
      try { out.push(await d.status()); } catch (e) { this.log('!', `${d.model.name} status: ${String(e)}`); }
    }
    this.last = out;
    this.ev.onDevices?.(out);
    return out;
  }

  call(key: string, method: string, args: unknown[]): Promise<unknown> {
    return this.driver(key).call(method, args);
  }

  /** Polls for hot-plug. WebHID also fires connect/disconnect events; callers can just call scan(). */
  watch(everyMs = 3000): void {
    if (this.timer) return;
    void this.scan();
    this.timer = setInterval(() => void this.scan(), everyMs);
  }

  async close(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await Promise.all([...this.drivers.values()].map((d) => d.close().catch(() => undefined)));
    this.drivers.clear();
  }
}
