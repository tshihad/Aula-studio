// SPDX-FileCopyrightText: 2026 tshihad
// SPDX-License-Identifier: MIT
// `aula` — command-line control for AULA keyboards (same core as the desktop and web apps).
import { DeviceManager } from '../core/manager';
import { NodeHidBackend } from '../core/transport/nodeHid';
import { MODELS } from '../core/models';
import { DEFAULT_LIGHTING } from '../core/drivers/aula04';
import type { LightingState, RGB } from '../core/types';

const HELP = `aula — control AULA keyboards from the terminal

Usage:
  aula list                         HID collections of supported keyboards (no writes)
  aula status                       connection and battery (2.4 GHz)
  aula time                         sync the keyboard clock with this computer
  aula light <mode|name> [options]  set the lighting effect
      --color ff0080  --brightness 0-5  --speed 0-5  --direction 0-1  --colorful
  aula modes                        list lighting effects
  aula bar <mode|name>              side light bar (Flowing, Red, Blue, Neon, Off)
  aula off                          lights off

Options:
  -v, --verbose                     print the raw HID traffic
`;

const args = process.argv.slice(2);
const verbose = args.includes('-v') || args.includes('--verbose');
const flag = (name: string): string | undefined => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const positional = args.filter((a, i) => !a.startsWith('-') && !(i > 0 && args[i - 1].startsWith('--') && args[i - 1] !== '--colorful' && args[i - 1] !== '--verbose'));

const parseColor = (s: string): RGB => {
  const m = /^#?([0-9a-f]{6})$/i.exec(s);
  if (!m) throw new Error(`Bad colour "${s}", use rrggbb`);
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

async function main(): Promise<void> {
  const [cmd, arg] = positional;
  if (!cmd || cmd === 'help' || args.includes('--help') || args.includes('-h')) { process.stdout.write(HELP); return; }
  const model = MODELS[0];

  if (cmd === 'modes') {
    for (const m of model.lightModes) console.log(`${String(m.mode).padStart(3)}  ${m.name}`);
    return;
  }

  const backend = new NodeHidBackend();
  if (cmd === 'list') {
    const all = await backend.list();
    const mine = all.filter((d) => MODELS.some((m) => m.usb.some((u) => u.vendorId === d.vendorId && u.productId === d.productId)));
    if (!mine.length) console.log('No supported keyboard found.');
    for (const d of mine) {
      console.log(`${d.vendorId.toString(16).padStart(4, '0')}:${d.productId.toString(16).padStart(4, '0')}  if=${d.interface ?? '?'}  usagePage=0x${(d.usagePage ?? 0).toString(16)} usage=0x${(d.usage ?? 0).toString(16)}  ${d.product ?? ''}  ${d.id}`);
    }
    return;
  }

  const mgr = new DeviceManager(backend, {
    onLog: (e) => { if (verbose || e.dir === '!' || e.dir === 'i') console.error(`${e.dir} ${e.text}`); },
  });
  try {
    await mgr.scan();
    const dev = mgr.devices[0];
    if (!dev) {
      console.error('No supported keyboard answered. Is it switched on, and (on Linux) are the udev rules installed?');
      process.exitCode = 1;
      return;
    }
    const drv = mgr.driver(dev.key);

    switch (cmd) {
      case 'status':
        console.log(`${dev.productName} (${model.name}) over ${dev.link.toUpperCase()}` +
          (dev.battery !== null ? ` — battery ${dev.battery}%` : dev.charging ? ' — on USB power' : ''));
        break;
      case 'time':
        await drv.syncTime();
        console.log('Clock synced.');
        break;
      case 'off':
        await drv.setLighting({ ...DEFAULT_LIGHTING, mode: 0 });
        console.log('Lights off.');
        break;
      case 'light': {
        if (!arg) throw new Error('Which mode? See `aula modes`.');
        const m = model.lightModes.find((x) => String(x.mode) === arg || x.name.toLowerCase() === arg.toLowerCase());
        if (!m) throw new Error(`Unknown mode "${arg}". See \`aula modes\`.`);
        const l: LightingState = {
          mode: m.mode,
          color: flag('color') ? parseColor(flag('color')!) : [255, 255, 255],
          colorful: args.includes('--colorful'),
          brightness: Number(flag('brightness') ?? model.lightRange.brightness),
          speed: Number(flag('speed') ?? 3),
          direction: Number(flag('direction') ?? 0),
        };
        await drv.setLighting(l);
        console.log(`Lighting set: ${m.name}`);
        break;
      }
      case 'bar': {
        const bm = model.barModes?.find((x) => x.name.toLowerCase() === (arg ?? '').toLowerCase() || String(x.mode) === arg);
        if (!bm) throw new Error(`Bar mode: ${model.barModes?.map((x) => x.name).join(', ')}`);
        await drv.setBarLight(bm.mode);
        console.log(`Side bar: ${bm.name}`);
        break;
      }
      default:
        throw new Error(`Unknown command "${cmd}". Run \`aula help\`.`);
    }
  } finally {
    await mgr.close();
  }
}

main().catch((e) => {
  console.error(`error: ${e instanceof Error ? e.message : String(e)}`);
  if (verbose && e instanceof Error) console.error(e.stack);
  process.exit(1);
});
