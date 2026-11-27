# AULA Studio

Control your **AULA S75 Pro** from **Linux, Windows, macOS, or a web browser**, all built from one TypeScript codebase.

AULA Studio is a cross-platform derivative of [AulaToolkit](https://github.com/livvaa/AulaToolkit),
which only supports Windows. It reuses AulaToolkit's reverse-engineered protocol and drops everything
tied to Windows (PowerShell helpers, the elevated helper, NSIS-only packaging).

> Licensing: original code is MIT; code ported from AulaToolkit is GPL-3.0 (see [License](#license)).
>
> Unofficial. Not affiliated with AULA. No warranty: protocols were reverse-engineered from the vendor driver.

## What it can do (S75 Pro)

| Feature | USB cable | 2.4 GHz dongle |
|---|---|---|
| Lighting effects (19), colour, brightness, speed, direction | ✅ | ✅ |
| Side light bar | ✅ | ✅ |
| Per-key RGB (paint on a keyboard view) | ✅ (+ read back) | ✅ |
| Key remapping: base + Fn layer, keys/shortcuts, media, mouse, disable | ✅ | ✅ |
| TFT screen: upload a picture or animated GIF (135×240, ≤141 frames) | ✅ | — |
| Device settings: Win-lock, Alt+F4 / Alt+Tab lock, Fn mode, sleep, debounce | ✅ | ✅ |
| Screen clock sync | ✅ | ✅ |
| Battery level | — (charging) | ✅ |
| Profile export / import (JSON) | ✅ | ✅ |

Bluetooth mode cannot be configured. That is a limitation of the keyboard, not of the app.

## One codebase, four ways to run it

```
             ┌──────────────────────── src/core ─────────────────────────┐
             │  protocol/aula04.ts   pure encoders (no I/O)              │
             │  drivers/aula04.ts    command sequencing, USB + 2.4 GHz   │
             │  manager.ts           discovery / hot-plug                │
             │  transport/hid.ts     HidBackend interface                │
             └───────────┬───────────────────────────────┬───────────────┘
              node-hid backend                    WebHID backend
          (transport/nodeHid.ts)              (transport/webHid.ts)
           │                  │                         │
   Electron main process    CLI (`aula`)        Browser build (Chrome/Edge)
   + React UI over IPC                          same React UI, drivers in-page
   Windows · macOS · Linux  Windows·macOS·Linux  any desktop OS with Chromium
```

- **Desktop app** (Electron): `src/main` owns the device through node-hid. `src/preload` exposes it to the UI as `window.aula`.
- **Web app**: the same UI (`src/renderer`), built with `vite.web.config.ts`. It runs the same driver in the page over WebHID, so nothing needs installing. You can host it on GitHub Pages.
- **CLI**: `src/cli` gives scripting and quick fixes from a terminal.
- The UI only knows the `DeviceApi` interface in `src/core/api.ts`. The desktop and web builds each provide their own implementation of it.

## Getting started

Requirements: Node.js 20+ (22 LTS recommended).

```bash
npm install
npm run dev          # desktop app with hot reload
npm run dev:web      # browser version at http://localhost:5173 (open in Chrome/Edge)
npm test             # protocol + driver tests (no keyboard needed)
npm run cli -- help  # CLI from source
```

### Linux: one-time permission setup

On Linux, HID devices are only readable by root by default. Install the udev rule. It is needed for the desktop app, the CLI, *and* Chrome's WebHID:

```bash
./scripts/install-udev.sh     # copies resources/linux/70-aula.rules to /etc/udev/rules.d
# then unplug/replug the keyboard or dongle
```

The `.deb` package installs the rule automatically.

### macOS

No setup is usually needed. If macOS asks for **Input Monitoring** permission, grant it under
System Settings → Privacy & Security. Builds are unsigned unless you add signing secrets (see CI).
On first launch, right-click → Open.

### Windows

No setup needed. Close the official AULA driver while you use AULA Studio, because both talk to the same interface.

## Building installers

```bash
npm run dist:linux   # AppImage + .deb   → release/<version>/
npm run dist:win     # NSIS installer + portable .exe
npm run dist:mac     # .dmg (x64 + arm64), must run on macOS
npm run build:web    # static site       → out/web/
npm run build:cli    # single-file CLI   → out/cli/aula.cjs
```

`.github/workflows/build.yml` builds all three desktop targets plus the web bundle on every push.

## CLI

```bash
aula list                      # supported HID collections (read-only)
aula status                    # link + battery
aula modes                     # lighting effects
aula light breath --color ff0080 --brightness 4 --speed 2
aula light spectrum
aula bar neon                  # side light bar
aula time                      # sync the screen clock
aula off
aula status -v                 # show raw HID traffic
```

## Project layout

```
src/
  core/                 platform-neutral, shared by every target
    protocol/aula04.ts  packet encoders (from AulaToolkit)
    drivers/aula04.ts   USB / 2.4 GHz sequencing (from AulaToolkit, backend-agnostic)
    models/             S75 Pro definition + key layout. Add new models here
    transport/          HidBackend interface, HidPort queue, node-hid + WebHID backends
    manager.ts          discovery and hot-plug
    api.ts              DeviceApi contract for the UI
  main/                 Electron main process
  preload/              IPC bridge → window.aula
  renderer/             React UI (desktop + web)
  cli/                  `aula` command
resources/linux/        udev rule + .deb post-install hook
tests/                  vitest: encoders + driver against a fake HID device
```

## Adding another AULA keyboard

Models that use the same "04" protocol (Sonix-based) only need a model file:

1. Copy `src/core/models/s75pro.ts` and adjust the USB ids, light modes, settings and screen.
2. Add a layout (`KeyDef[]` with keymap `idx` and LED `light` slots).
3. Register it in `src/core/models/index.ts` and add its ids to `resources/linux/70-aula.rules`.

AulaToolkit also has drivers for other protocols (F75, L99, SC-series mice), which could be ported the same way.

## Debugging

- The **Log** tab shows every HID packet.
- `AULA_DEBUG=1 npm run dev` mirrors the log to the terminal.
- `AULA_TAB=keys AULA_SCREENSHOT=out.png npx electron .` captures a tab and quits. This is handy for docs and CI smoke tests.

## License

Licensing is per file: every source file says which license applies in an `SPDX-License-Identifier` header. The setup follows the [REUSE](https://reuse.software) convention.

- **MIT** ([LICENSES/MIT.txt](LICENSES/MIT.txt)) covers original AULA Studio code: the UI, the Electron shell, the HID interface, the WebHID backend, the device manager, the CLI and the build tooling.
- **GPL-3.0-or-later** ([LICENSES/GPL-3.0-or-later.txt](LICENSES/GPL-3.0-or-later.txt)) covers code ported from AulaToolkit: the protocol, driver, model and layout, keycodes, shared types, and the node-hid transport.

Every distributed build includes the GPL code, so the desktop installers, the web bundle and the CLI are **GPL-3.0-or-later as a whole**.
You may take the MIT-licensed files and use them on their own under MIT.
See [LICENSE](LICENSE) and [NOTICE.md](NOTICE.md) for details.
