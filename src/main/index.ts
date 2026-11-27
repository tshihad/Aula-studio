// SPDX-FileCopyrightText: 2026 tshihad
// SPDX-License-Identifier: MIT
// Electron main process: owns the HID devices (node-hid) and serves the UI over IPC.
import { app, BrowserWindow, ipcMain, shell } from 'electron';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DeviceManager } from '../core/manager';
import { NodeHidBackend } from '../core/transport/nodeHid';
import { IPC } from '../core/api';

const here = dirname(fileURLToPath(import.meta.url));
let win: BrowserWindow | null = null;

const send = (channel: string, payload: unknown): void => {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
};

const manager = new DeviceManager(new NodeHidBackend(), {
  onDevices: (d) => send(IPC.devices, d),
  onLog: (e) => { send(IPC.log, e); if (process.env.AULA_DEBUG) console.log(e.dir, e.text); },
  onProgress: (key, task, done, total) => send(IPC.progress, { key, task, done, total }),
});

ipcMain.handle(IPC.list, () => manager.devices);
ipcMain.handle(IPC.rescan, async () => { await manager.scan(); return manager.devices; });
ipcMain.handle(IPC.call, (_e, key: string, method: string, args: unknown[]) => manager.call(key, method, args));

function createWindow(): void {
  win = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 900,
    minHeight: 620,
    title: 'AULA Studio',
    backgroundColor: '#101114',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(here, '../preload/index.cjs'),
      sandbox: true,
      contextIsolation: true,
    },
  });
  win.webContents.setWindowOpenHandler(({ url }) => { void shell.openExternal(url); return { action: 'deny' }; });
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void win.loadFile(join(here, '../renderer/index.html'), { hash: process.env.AULA_TAB ?? '' });

  // AULA_SCREENSHOT=/path/out.png: capture the window once loaded, then quit (docs / CI smoke test).
  const shot = process.env.AULA_SCREENSHOT;
  if (shot) {
    win.webContents.once('did-finish-load', () => setTimeout(async () => {
      const img = await win!.webContents.capturePage();
      const { writeFileSync } = await import('node:fs');
      writeFileSync(shot, img.toPNG());
      app.quit();
    }, 2500));
  }
}

app.whenReady().then(() => {
  createWindow();
  manager.watch(3000);
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => {
  void manager.close();
  if (process.platform !== 'darwin') app.quit();
});
