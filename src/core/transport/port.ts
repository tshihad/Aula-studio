// SPDX-FileCopyrightText: Livvaa and AulaToolkit contributors
// SPDX-FileCopyrightText: 2026 tshihad (modifications)
// SPDX-License-Identifier: GPL-3.0-or-later
// A HidConnection plus the conventions drivers need:
//  - input reports are buffered into a queue that drivers can await with a timeout;
//  - every operation is serialised per port so protocol sequences never interleave.
// Adapted from AulaToolkit's node-hid transport (GPL-3.0-or-later), made backend-agnostic.
import type { HidBackend, HidConnection, HidInfo } from './hid';

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export const hex = (b: ArrayLike<number>, max = 64): string =>
  Array.from(b).slice(0, max).map((x) => x.toString(16).padStart(2, '0')).join(' ') + (b.length > max ? ' …' : '');

export class HidPort {
  private queue: Uint8Array[] = [];
  private waiters: ((b: Uint8Array | null) => void)[] = [];
  private tail: Promise<unknown> = Promise.resolve();
  private pending = 0;
  private off: (() => void) | null = null;

  private constructor(private conn: HidConnection | null, readonly info: HidInfo) {
    this.off = conn!.onInput((b) => this.push(b));
  }

  static async open(backend: HidBackend, info: HidInfo): Promise<HidPort> {
    return new HidPort(await backend.open(info), info);
  }

  get id(): string { return this.info.id; }
  get busy(): boolean { return this.pending > 0; }

  private get c(): HidConnection {
    if (!this.conn) throw new Error('port closed');
    return this.conn;
  }

  private push(b: Uint8Array): void {
    const w = this.waiters.shift();
    if (w) w(b);
    else { this.queue.push(b); if (this.queue.length > 128) this.queue.shift(); }
  }

  /** Serialises an operation on this port. */
  exclusive<T>(fn: () => Promise<T>): Promise<T> {
    this.pending++;
    const run = this.tail.then(fn, fn).finally(() => { this.pending--; });
    this.tail = run.catch(() => undefined);
    return run;
  }

  flushInput(): void { this.queue = []; }

  nextInput(timeoutMs: number): Promise<Uint8Array | null> {
    if (this.queue.length) return Promise.resolve(this.queue.shift()!);
    return new Promise((resolve) => {
      const w = (b: Uint8Array | null): void => { clearTimeout(t); resolve(b); };
      const t = setTimeout(() => { this.waiters = this.waiters.filter((x) => x !== w); resolve(null); }, timeoutMs);
      this.waiters.push(w);
    });
  }

  sendFeature(reportId: number, data: Uint8Array): Promise<void> { return this.c.sendFeature(reportId, data); }
  getFeature(reportId: number, length: number): Promise<Uint8Array> { return this.c.getFeature(reportId, length); }
  write(reportId: number, data: Uint8Array): Promise<void> { return this.c.write(reportId, data); }

  async close(): Promise<void> {
    const c = this.conn; this.conn = null;
    this.off?.();
    this.waiters.splice(0).forEach((w) => w(null));
    try { await c?.close(); } catch { /* ignore */ }
  }
}

/** Tries to read a 64-byte feature report; true when the collection has one of that id. Harmless probe. */
export async function hasFeatureReport(backend: HidBackend, info: HidInfo, reportId: number, length: number): Promise<boolean> {
  let port: HidPort | null = null;
  try {
    port = await HidPort.open(backend, info);
    const r = await port.getFeature(reportId, length);
    return r.length >= 64;
  } catch {
    return false;
  } finally {
    await port?.close();
  }
}
