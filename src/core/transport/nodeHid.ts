// SPDX-FileCopyrightText: Livvaa and AulaToolkit contributors
// SPDX-FileCopyrightText: 2026 tshihad (modifications)
// SPDX-License-Identifier: GPL-3.0-or-later
// node-hid backend (Electron main process + CLI). Works on Windows, macOS and Linux via hidapi.
import HID from 'node-hid';
import type { HidBackend, HidConnection, HidInfo } from './hid';

/** Interface number from the path (Windows "MI_03") or from hidapi (macOS / Linux). */
function ifaceOf(d: HID.Device): number | undefined {
  const m = /mi_(\d\d)/i.exec(d.path ?? '');
  if (m) return parseInt(m[1], 10);
  return typeof d.interface === 'number' && d.interface >= 0 ? d.interface : undefined;
}

class NodeHidConnection implements HidConnection {
  private listeners: ((b: Uint8Array) => void)[] = [];
  constructor(readonly info: HidInfo, private dev: HID.HIDAsync) {
    // node-hid starts its read loop on the first 'data' listener; register exactly one.
    dev.on('data', (b: Buffer) => { const u = Uint8Array.from(b); for (const l of this.listeners) l(u); });
    dev.on('error', () => { /* surfaces as timeouts; the manager re-enumerates */ });
  }

  async sendFeature(reportId: number, data: Uint8Array): Promise<void> {
    const buf = Buffer.alloc(data.length + 1);
    buf[0] = reportId; buf.set(data, 1);
    await this.dev.sendFeatureReport(buf);
  }

  async getFeature(reportId: number, length: number): Promise<Uint8Array> {
    // hidapi always puts the report id (0 for unnumbered reports) in byte 0 on every OS.
    const b = await this.dev.getFeatureReport(reportId, length);
    return Uint8Array.from(b).subarray(1);
  }

  async write(reportId: number, data: Uint8Array): Promise<void> {
    const buf = Buffer.alloc(data.length + 1);
    buf[0] = reportId; buf.set(data, 1);
    await this.dev.write(buf);
  }

  onInput(cb: (b: Uint8Array) => void): () => void {
    this.listeners.push(cb);
    return () => { this.listeners = this.listeners.filter((l) => l !== cb); };
  }

  async close(): Promise<void> {
    this.listeners = [];
    await this.dev.close();
  }
}

export class NodeHidBackend implements HidBackend {
  readonly name = 'node-hid';

  async list(): Promise<HidInfo[]> {
    const devs = await HID.devicesAsync();
    // On Linux/macOS one device node is listed once per top-level collection: keep one entry per
    // path, preferring a vendor-defined collection (usage page >= 0xFF00) for the usage fields.
    const byPath = new Map<string, HidInfo>();
    for (const d of devs) {
      if (!d.path) continue;
      const prev = byPath.get(d.path);
      if (prev && (prev.usagePage ?? 0) >= 0xff00) continue;
      byPath.set(d.path, {
        id: d.path, vendorId: d.vendorId, productId: d.productId, product: d.product,
        usagePage: d.usagePage, usage: d.usage, interface: ifaceOf(d),
      });
    }
    return [...byPath.values()];
  }

  async open(info: HidInfo): Promise<HidConnection> {
    const dev = await HID.HIDAsync.open(info.id, { nonExclusive: true });
    return new NodeHidConnection(info, dev);
  }
}
