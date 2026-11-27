// SPDX-FileCopyrightText: 2026 tshihad
// SPDX-License-Identifier: MIT
// Drives the real Aula04Driver + DeviceManager against an in-memory fake HID backend, so the
// sequencing (not just the encoders) is covered on every OS without a keyboard attached.
import { describe, expect, it } from 'vitest';
import type { HidBackend, HidConnection, HidInfo } from '../src/core/transport/hid';
import { DeviceManager } from '../src/core/manager';
import * as P from '../src/core/protocol/aula04';

/** S75 Pro 2.4 GHz dongle: answers every 32-byte frame by echoing cmd/len/seq; battery = 77 %. */
class FakeDongle implements HidBackend {
  readonly name = 'fake';
  writes: Uint8Array[] = [];
  readonly infos: HidInfo[] = [
    { id: 'kbd', vendorId: 0x05ac, productId: 0x024f, usagePage: 0x01, usage: 0x06, interface: 0 },
    { id: 'vendor', vendorId: 0x05ac, productId: 0x024f, usagePage: 0xff60, usage: 0x61, interface: 3 },
  ];
  async list(): Promise<HidInfo[]> { return this.infos; }
  async open(info: HidInfo): Promise<HidConnection> {
    const listeners: ((b: Uint8Array) => void)[] = [];
    const self = this;
    return {
      info,
      async sendFeature() { throw new Error('no feature reports on the dongle'); },
      async getFeature() { throw new Error('no feature reports on the dongle'); },
      async write(_id, data) {
        if (info.id !== 'vendor') return; // the keyboard collection silently ignores it
        self.writes.push(Uint8Array.from(data));
        const r = new Uint8Array(32);
        r.set(data.subarray(0, 3));
        if (data[0] === P.DONGLE_CMD.BATTERY) r[3] = 77;
        setTimeout(() => listeners.forEach((l) => l(r)), 1);
      },
      onInput(cb) { listeners.push(cb); return () => undefined; },
      async close() { /* noop */ },
    };
  }
}

describe('Aula04Driver over a fake 2.4 GHz dongle', () => {
  it('attaches on the vendor collection and reads the battery', async () => {
    const be = new FakeDongle();
    const mgr = new DeviceManager(be);
    await mgr.scan();
    expect(mgr.devices).toHaveLength(1);
    expect(mgr.devices[0]).toMatchObject({ key: 's75pro:2.4g', link: '2.4g', battery: 77 });
    await mgr.close();
  });

  it('sends a checksummed lighting frame', async () => {
    const be = new FakeDongle();
    const mgr = new DeviceManager(be);
    await mgr.scan();
    be.writes = [];
    await mgr.call('s75pro:2.4g', 'setLighting', [{ mode: 1, color: [255, 0, 0], colorful: false, brightness: 5, speed: 3, direction: 0 }]);
    const f = be.writes[0];
    expect(f[0]).toBe(P.DONGLE_CMD.LIGHT);
    expect(Array.from(f.subarray(3, 7))).toEqual([1, 255, 0, 0]);
    expect(f[31]).toBe(Array.from(f.subarray(0, 31)).reduce((a, b) => a + b, 0) & 0xff);
    await mgr.close();
  });

  it('refuses methods that are not whitelisted', async () => {
    const be = new FakeDongle();
    const mgr = new DeviceManager(be);
    await mgr.scan();
    await expect(mgr.call('s75pro:2.4g', 'close', [])).rejects.toThrow(/Unknown method/);
    await mgr.close();
  });
});
