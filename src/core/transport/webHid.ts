// SPDX-FileCopyrightText: 2026 tshihad
// SPDX-License-Identifier: MIT
// WebHID backend for the browser build (Chrome / Edge / Opera, desktop).
// Note: WebHID only sees devices the user granted through `requestAccess()`.
import type { HidBackend, HidConnection, HidInfo } from './hid';

// Minimal WebHID typings (not in lib.dom yet).
interface HIDCollectionInfo { usagePage: number; usage: number }
interface HIDInputReportEvent extends Event { reportId: number; data: DataView }
export interface WebHIDDevice extends EventTarget {
  opened: boolean;
  vendorId: number;
  productId: number;
  productName: string;
  collections: HIDCollectionInfo[];
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: BufferSource): Promise<void>;
  sendFeatureReport(reportId: number, data: BufferSource): Promise<void>;
  receiveFeatureReport(reportId: number): Promise<DataView>;
}
interface WebHID extends EventTarget {
  getDevices(): Promise<WebHIDDevice[]>;
  requestDevice(o: { filters: { vendorId?: number; productId?: number; usagePage?: number }[] }): Promise<WebHIDDevice[]>;
}

export const webHid = (): WebHID | undefined => (globalThis.navigator as unknown as { hid?: WebHID } | undefined)?.hid;
export const webHidSupported = (): boolean => !!webHid();

const ids = new WeakMap<WebHIDDevice, string>();
let nextId = 1;
const idOf = (d: WebHIDDevice): string => {
  let id = ids.get(d);
  if (!id) { id = `webhid-${nextId++}`; ids.set(d, id); }
  return id;
};

const bytes = (dv: DataView): Uint8Array => new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength).slice();

class WebHidConnection implements HidConnection {
  private listeners: ((b: Uint8Array) => void)[] = [];
  private handler = (e: Event): void => {
    const u = bytes((e as HIDInputReportEvent).data);
    for (const l of this.listeners) l(u);
  };

  constructor(readonly info: HidInfo, private dev: WebHIDDevice) {
    dev.addEventListener('inputreport', this.handler);
  }

  sendFeature(reportId: number, data: Uint8Array): Promise<void> { return this.dev.sendFeatureReport(reportId, data as BufferSource); }

  async getFeature(reportId: number, length: number): Promise<Uint8Array> {
    const b = bytes(await this.dev.receiveFeatureReport(reportId));
    // Normalise: drop a leading report-id byte if the browser included one.
    return b.length >= length && b[0] === reportId ? b.subarray(1) : b;
  }

  write(reportId: number, data: Uint8Array): Promise<void> { return this.dev.sendReport(reportId, data as BufferSource); }

  onInput(cb: (b: Uint8Array) => void): () => void {
    this.listeners.push(cb);
    return () => { this.listeners = this.listeners.filter((l) => l !== cb); };
  }

  async close(): Promise<void> {
    this.listeners = [];
    this.dev.removeEventListener('inputreport', this.handler);
    if (this.dev.opened) await this.dev.close();
  }
}

export class WebHidBackend implements HidBackend {
  readonly name = 'webhid';
  private byId = new Map<string, WebHIDDevice>();

  async list(): Promise<HidInfo[]> {
    const hid = webHid();
    if (!hid) return [];
    const devs = await hid.getDevices();
    this.byId.clear();
    return devs.map((d) => {
      const id = idOf(d);
      this.byId.set(id, d);
      const vendor = d.collections.find((c) => c.usagePage >= 0xff00);
      return { id, vendorId: d.vendorId, productId: d.productId, product: d.productName, usagePage: (vendor ?? d.collections[0])?.usagePage, usage: (vendor ?? d.collections[0])?.usage };
    });
  }

  async open(info: HidInfo): Promise<HidConnection> {
    const d = this.byId.get(info.id);
    if (!d) throw new Error('device not granted');
    if (!d.opened) await d.open();
    return new WebHidConnection(info, d);
  }

  /** Shows the browser's device chooser. Must be called from a user gesture. */
  async requestAccess(filters: { vendorId: number; productId: number }[]): Promise<void> {
    const hid = webHid();
    if (!hid) throw new Error('WebHID is not available in this browser. Use Chrome, Edge or the desktop app.');
    await hid.requestDevice({ filters });
  }

  onChange(cb: () => void): void {
    webHid()?.addEventListener('connect', cb);
    webHid()?.addEventListener('disconnect', cb);
  }
}
