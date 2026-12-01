// SPDX-FileCopyrightText: Livvaa and AulaToolkit contributors
// SPDX-FileCopyrightText: 2026 tshihad (modifications)
// SPDX-License-Identifier: GPL-3.0-or-later
// Transport + sequencing for the AULA "04" keyboard protocol (S75 Pro and siblings).
// Ported from AulaToolkit (https://github.com/livvaa/AulaToolkit), GPL-3.0-or-later.
// Changes: runs on any HidBackend (node-hid or WebHID); live LED watching / OSD removed.
import type { DeviceModel, DeviceStatus, KeyAction, LightingState, Link, Macro, RGB, ScreenFrame } from '../types';
import * as P from '../protocol/aula04';
import type { HidBackend, HidInfo, Logger } from '../transport/hid';
import { HidPort, hasFeatureReport, hex, sleep } from '../transport/port';

export interface DriverContext {
  log: Logger;
  onProgress?: (task: 'screen', done: number, total: number) => void;
}

interface Ports { main?: HidPort; dongle?: HidPort; screenCandidates: HidInfo[]; screen?: HidPort }

/** Methods the UI may call by name (over IPC on desktop, directly on the web). */
export const DRIVER_METHODS = [
  'setLighting', 'setBarLight', 'setUserLight', 'setSettings', 'setKeymap', 'setMacros',
  'syncTime', 'uploadScreen', 'resetKeyboard', 'factoryReset', 'readUserLight', 'status',
] as const;
export type DriverMethod = (typeof DRIVER_METHODS)[number];

export class Aula04Driver {
  readonly key: string;
  readonly link: Link;
  private battery: number | null = null;
  private batteryAt: number | null = null;
  private screenBusy = false;

  private constructor(readonly model: DeviceModel, private backend: HidBackend, private ports: Ports, private ctx: DriverContext) {
    this.link = ports.main ? 'usb' : '2.4g';
    this.key = `${model.id}:${this.link}`;
  }

  get productName(): string { return (this.ports.main ?? this.ports.dongle)?.info.product ?? this.model.name; }
  /** Collection ids in use; the driver is dropped when one of them disappears. */
  get ids(): string[] { return [this.port.id]; }

  /** Finds the configuration collections among `devices` (all collections of the matching USB ids). */
  static async attach(model: DeviceModel, backend: HidBackend, devices: HidInfo[], ctx: DriverContext): Promise<Aula04Driver | null> {
    const ids = (role: 'usb' | 'dongle') => model.usb.filter((u) => u.role === role);
    const match = (d: HidInfo, role: 'usb' | 'dongle') => ids(role).find((u) => u.vendorId === d.vendorId && u.productId === d.productId);
    const ports: Ports = { screenCandidates: [] };

    // USB cable: the collection that owns the 64-byte feature report (report id 0).
    const usb = devices.filter((d) => match(d, 'usb'));
    if (usb.length) {
      const pref = usb.slice().sort((a, b) => score(a, match(a, 'usb')!.iface) - score(b, match(b, 'usb')!.iface));
      for (const d of pref) {
        if (await hasFeatureReport(backend, d, 0, 65)) { ports.main = await HidPort.open(backend, d); break; }
      }
      ports.screenCandidates = usb.filter((d) => d.id !== ports.main?.id);
      if (!ports.main) ctx.log('!', `${model.name}: no collection answered a 64-byte feature read; is the keyboard in Bluetooth mode?`);
    }

    // 2.4 GHz dongle: 32-byte output/input reports on the vendor collection (interface 3 on the S75 Pro dongle).
    if (!ports.main) {
      const dongles = devices.filter((d) => match(d, 'dongle'));
      const pref = dongles.slice().sort((a, b) => score(a, match(a, 'dongle')!.iface) - score(b, match(b, 'dongle')!.iface));
      let openFailures = 0;
      for (const d of pref) {
        let port: HidPort | null = null;
        try {
          port = await HidPort.open(backend, d);
        } catch { openFailures++; continue; }
        try {
          const r = await radioOnce(port, P.dongleFrame(P.DONGLE_CMD.BATTERY, 0x01, 0));
          if (r) { ports.dongle = port; break; }
          await port.close();
        } catch { await port.close(); }
      }
      if (dongles.length && !ports.dongle) {
        ctx.log('!', openFailures === dongles.length
          ? `${model.name}: dongle found but it could not be opened — permission denied? (Linux: install the udev rules)`
          : `${model.name}: dongle found but the keyboard did not answer (asleep or off?)`);
      }
    }

    if (!ports.main && !ports.dongle) return null;
    const drv = new Aula04Driver(model, backend, ports, ctx);
    ctx.log('i', `${model.name} attached over ${drv.link.toUpperCase()}`);
    return drv;
  }

  async status(): Promise<DeviceStatus> {
    // Asleep it doesn't answer: keep the last reading. No level is reported over USB (charging).
    if (this.link === '2.4g') {
      const b = await this.readBattery();
      if (b !== null) { this.battery = b; this.batteryAt = Date.now(); }
    }
    return { key: this.key, modelId: this.model.id, link: this.link, productName: this.productName, battery: this.battery, batteryAt: this.batteryAt, charging: this.link === 'usb' };
  }

  /** Generic dispatcher so IPC can reach driver methods by name. Only whitelisted methods. */
  async call(method: string, args: unknown[]): Promise<unknown> {
    if (!(DRIVER_METHODS as readonly string[]).includes(method)) throw new Error(`Unknown method ${method}`);
    const fn = (this as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[method];
    return fn.apply(this, args);
  }

  async close(): Promise<void> {
    await Promise.all([this.ports.main?.close(), this.ports.dongle?.close(), this.ports.screen?.close()]);
  }

  // ---- low level ----
  private get port(): HidPort { return (this.ports.main ?? this.ports.dongle)!; }

  private async feature(bytes: Uint8Array, readback: boolean): Promise<Uint8Array | null> {
    const main = this.ports.main!;
    this.ctx.log('→', hex(bytes, 16));
    await sleep(P.CMD_DELAY_MS);
    await main.sendFeature(0, bytes);
    if (!readback) return null;
    await sleep(P.CMD_DELAY_MS);
    let res = await main.getFeature(0, 65);
    this.ctx.log('←', hex(res, 16));
    if (res[1] === bytes[1] && res[3] === 0xff) {
      this.ctx.log('!', 'device reported 0xff, retrying');
      await sleep(P.CMD_DELAY_MS);
      await main.sendFeature(0, bytes);
      await sleep(P.CMD_DELAY_MS);
      res = await main.getFeature(0, 65);
      this.ctx.log('←', hex(res, 16));
    }
    return res;
  }

  private cmd(op: number, b2 = 0, count = 0, readback = true): Promise<Uint8Array | null> {
    return this.feature(P.command(op, b2, count), readback);
  }

  private async block(data: Uint8Array): Promise<void> {
    const main = this.ports.main!;
    await sleep(P.CMD_DELAY_MS);
    for (let i = 0; i < data.length; i += 64) {
      const chunk = data.subarray(i, i + 64);
      this.ctx.log('→', hex(chunk, 16));
      for (let tries = 0; ; tries++) {
        try { await main.sendFeature(0, chunk); break; } catch (e) {
          if (tries >= 10) throw e;
          await sleep(P.CMD_DELAY_MS);
        }
      }
      await sleep(P.CMD_DELAY_MS);
    }
  }

  private async radio(frame: Uint8Array): Promise<Uint8Array | null> {
    this.ctx.log('⇢', hex(frame, 16));
    const r = await radioOnce(this.ports.dongle!, frame);
    if (r) this.ctx.log('⇠', hex(r, 16));
    else this.ctx.log('!', 'no answer from the keyboard');
    return r;
  }

  private async radioMany(frames: Uint8Array[]): Promise<void> {
    for (const f of frames) { await this.radio(f); await sleep(2); }
  }

  private async usbWrite(op: number, payload: Uint8Array, b2 = 0, apply = true): Promise<void> {
    await this.cmd(P.OP.BEGIN);
    await this.cmd(op, b2, 1);
    await this.feature(payload, false);
    await this.cmd(P.OP.END);
    if (apply) await this.cmd(P.OP.APPLY, 0, 0, false);
  }

  private async usbBlock(op: number, block: Uint8Array): Promise<void> {
    await this.cmd(P.OP.BEGIN);
    await this.cmd(op, 0, P.BLOCK / 64);
    await this.block(block);
    await this.cmd(P.OP.END);
    await this.cmd(P.OP.APPLY);
  }

  // ---- public API ----
  setLighting(l: LightingState): Promise<void> {
    return this.port.exclusive(async () => {
      const p = P.lightPayload(l);
      if (this.link === '2.4g') { await this.radio(P.dongleShort(P.DONGLE_CMD.LIGHT, p)); return; }
      await this.usbWrite(P.OP.LIGHT, p);
    });
  }

  setBarLight(mode: number): Promise<void> {
    return this.port.exclusive(async () => {
      if (this.link === '2.4g') {
        const d = new Uint8Array(28); d[0] = mode; d[14] = 0xaa; d[15] = 0x55;
        await this.radio(P.dongleFrame(P.DONGLE_CMD.LIGHT, 0x01, 0, d));
        return;
      }
      await this.usbWrite(P.OP.LIGHT, P.barPayload(mode));
    });
  }

  setUserLight(colors: Record<number, RGB>, brightness = 5): Promise<void> {
    return this.port.exclusive(async () => {
      const keys = this.model.layout;
      const p = P.lightPayload({ mode: P.USER_LIGHT_MODE, colorful: false, brightness, speed: 0 });
      const block = P.userLightBlock(keys, colors);
      if (this.link === '2.4g') {
        await this.radio(P.dongleShort(P.DONGLE_CMD.LIGHT, p));
        await this.radioMany(P.dongleBlock(P.DONGLE_CMD.USER_LIGHT, block));
        return;
      }
      await this.usbWrite(P.OP.LIGHT, p);
      await this.usbBlock(P.OP.USER_LIGHT, block);
    });
  }

  /** Current LED colours by key code (USB only). */
  readUserLight(): Promise<Record<number, RGB> | null> {
    if (this.link !== 'usb') return Promise.resolve(null);
    return this.port.exclusive(async () => {
      const main = this.ports.main!;
      const n = P.BLOCK / 64;
      await main.sendFeature(0, P.command(P.OP.USER_LIGHT_READ, 0, n));
      await sleep(5);
      const ack = await main.getFeature(0, 65);
      let ok = ack[1] === P.OP.USER_LIGHT_READ && ack[3] === 0x01;
      const buf = new Uint8Array(P.BLOCK);
      if (ok) {
        for (let i = 0; i < n; i++) {
          await sleep(1);
          const r = await main.getFeature(0, 65);
          if (r.length < 64) { ok = false; break; }
          buf.set(r.subarray(0, 64), i * 64);
        }
      }
      await main.sendFeature(0, P.command(P.OP.END));
      await sleep(5);
      await main.getFeature(0, 65);
      return ok ? P.decodeUserLightBlock(this.model.layout, buf) : null;
    });
  }

  setSettings(s: Record<string, number>): Promise<void> {
    return this.port.exclusive(async () => {
      const p = P.settingsPayload(s, this.model.settingsBytes);
      if (this.link === '2.4g') { await this.radio(P.dongleShort(P.DONGLE_CMD.SETTINGS, p)); return; }
      await this.cmd(P.OP.BEGIN);
      await this.cmd(P.OP.SETTINGS, 1, 1);
      await this.feature(p, false);
      await this.cmd(P.OP.END);
    });
  }

  setKeymap(layer: 'base' | 'fn', actions: Record<number, KeyAction>): Promise<void> {
    return this.port.exclusive(async () => {
      const block = P.keymapBlock(this.model.layout, actions);
      if (this.link === '2.4g') { await this.radioMany(P.dongleBlock(layer === 'fn' ? P.DONGLE_CMD.KEYMAP_FN : P.DONGLE_CMD.KEYMAP, block)); return; }
      await this.usbBlock(layer === 'fn' ? P.OP.KEYMAP_FN : P.OP.KEYMAP, block);
    });
  }

  setMacros(macros: Macro[]): Promise<void> {
    return this.port.exclusive(async () => {
      if (this.link === '2.4g') {
        const { data, chunks, lastLen } = P.macroBlockWireless(macros);
        const frames: Uint8Array[] = [];
        for (let i = 0; i < chunks; i++) frames.push(P.dongleFrame(P.DONGLE_CMD.MACRO, i === chunks - 1 ? lastLen : 0x1c, i, data.subarray(i * 28, i * 28 + 28)));
        await this.radioMany(frames);
        return;
      }
      const { data, packets } = P.macroBlock(macros);
      await this.cmd(P.OP.MACRO_BEGIN);
      await this.cmd(P.OP.MACRO, 0, packets);
      await sleep(30);
      await this.block(data);
      await sleep(30);
      await this.cmd(P.OP.END);
    });
  }

  syncTime(slot = 1): Promise<void> {
    return this.port.exclusive(async () => {
      const p = P.timePayload(new Date(), slot);
      if (this.link === '2.4g') { await this.radio(P.dongleShort(P.DONGLE_CMD.TIME, p)); return; }
      await this.cmd(P.OP.BEGIN);
      await this.cmd(P.OP.TIME, 0, 1);
      await this.feature(p, true);
      await this.cmd(P.OP.END);
    });
  }

  /** Uploads frames (RGB565) to the TFT. USB only. Frames must pass P.validateScreenFrames. */
  uploadScreen(frames: ScreenFrame[], slot = P.SCREEN_SLOT): Promise<void> {
    return this.port.exclusive(async () => {
      const s = this.model.screen;
      if (!s || !this.model.features.screen) throw new Error('No screen on this model');
      if (this.link !== 'usb') throw new Error('The screen can only be updated over the USB cable');
      if (this.screenBusy) throw new Error('Screen upload already running');
      if (slot !== P.SCREEN_SLOT) throw new Error(`Only screen slot ${P.SCREEN_SLOT} is supported`);
      const prepared = frames.map((f) => ({ ...f, pixels: toU8(f.pixels) }));
      P.validateScreenFrames(prepared, s); // before anything is sent to the keyboard
      this.screenBusy = true;
      try {
        const screen = await this.openScreenPort();
        const { data, chunks } = P.screenImage(prepared, s);
        await this.cmd(P.OP.BEGIN);
        await this.cmd(P.OP.SCREEN, slot, chunks);
        let completed = false;
        try {
          for (let i = 0; i < chunks; i++) {
            this.ctx.onProgress?.('screen', i, chunks);
            const chunk = data.subarray(i * s.chunk, (i + 1) * s.chunk);
            screen.flushInput();
            await screen.write(0, chunk);
            await screen.nextInput(300);
            if (i % 8 === 0) this.ctx.log('→', `screen chunk ${i + 1}/${chunks}`);
          }
          completed = true;
        } finally {
          // Always close the transfer, so a failed upload does not leave the keyboard mid-transfer.
          if (!completed) this.ctx.log('!', 'screen upload interrupted, closing the transfer');
          await this.cmd(P.OP.END).catch(() => undefined);
          this.ctx.onProgress?.('screen', chunks, chunks);
        }
        this.ctx.log('i', `screen upload done (${frames.length} frames, ${chunks} chunks)`);
      } finally { this.screenBusy = false; }
    });
  }

  private async openScreenPort(): Promise<HidPort> {
    if (this.ports.screen) return this.ports.screen;
    const probe = new Uint8Array(this.model.screen!.chunk).fill(0xff);
    for (const d of this.ports.screenCandidates) {
      let port: HidPort | null = null;
      try {
        port = await HidPort.open(this.backend, d);
        // A collection without a 4096-byte output report rejects the write before anything reaches the device.
        await port.write(0, probe);
        this.ports.screen = port;
        return port;
      } catch { await port?.close(); }
    }
    throw new Error('Screen interface not found: reconnect the keyboard over USB');
  }

  /** Vendor-style reset: factory key maps, no macros, default effect and settings. */
  async resetKeyboard(): Promise<void> {
    await this.setMacros([]);
    await this.setKeymap('base', {});
    if (this.model.features.fnLayer) await this.setKeymap('fn', {});
    await this.setSettings(Object.fromEntries((this.model.settings ?? []).map((s) => [s.key, s.default])));
    await this.setLighting(DEFAULT_LIGHTING);
  }

  /** Reset plus cleared per-key colours and the side light bar. */
  async factoryReset(): Promise<void> {
    await this.resetKeyboard();
    if (this.model.features.perkey) await this.setUserLight({}, 5).catch(() => undefined);
    if (this.model.features.bar) await this.setBarLight(0x20).catch(() => undefined);
    await this.setLighting(DEFAULT_LIGHTING);
  }

  private async readBattery(): Promise<number | null> {
    if (this.link !== '2.4g') return null;
    return this.port.exclusive(async () => {
      const r = await this.radio(P.dongleFrame(P.DONGLE_CMD.BATTERY, 0x01, 0));
      return r && r[0] === 0x20 && r[3] ? Math.min(100, r[3]) : null;
    });
  }
}

export const DEFAULT_LIGHTING: LightingState = { mode: 11, color: [255, 255, 255], colorful: true, brightness: 5, speed: 3, direction: 0 };

function score(d: HidInfo, iface?: number): number {
  let s = 10;
  if ((d.usagePage ?? 0) >= 0xff00) s -= 5;
  if (iface !== undefined && d.interface === iface) s -= 3;
  return s;
}

async function radioOnce(port: HidPort, frame: Uint8Array): Promise<Uint8Array | null> {
  port.flushInput();
  try { await port.write(0, frame); } catch { await sleep(10); await port.write(0, frame); }
  await sleep(5);
  const deadline = Date.now() + 300;
  while (Date.now() < deadline) {
    const r = await port.nextInput(deadline - Date.now());
    if (!r) break;
    const body = r.length === 33 ? r.subarray(1) : r;
    if (body[0] === frame[0] && body[1] === frame[1] && body[2] === frame[2]) return Uint8Array.from(body);
  }
  return null;
}

function toU8(v: unknown): Uint8Array {
  if (v instanceof Uint8Array) return v;
  if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  if (Array.isArray(v)) return Uint8Array.from(v);
  if (v && typeof v === 'object') return Uint8Array.from(Object.values(v as Record<string, number>));
  throw new Error('Invalid pixel buffer');
}
