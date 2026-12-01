// SPDX-FileCopyrightText: 2026 tshihad
// SPDX-License-Identifier: MIT
import { useCallback, useEffect, useRef, useState } from 'react';
import type { DeviceStatus, LogEntry } from '../../core/types';
import { MODELS, modelById } from '../../core/models';
import { api, isWeb, webHidAvailable } from './lib/api';
import { useProfile } from './lib/profile';
import { KeysPanel, LightingPanel, LogPanel, OverviewPanel, PerKeyPanel, RUN_FAILED, SettingsPanel } from './components/panels';
import { ScreenPanel } from './components/ScreenPanel';

type Tab = 'overview' | 'lighting' | 'perkey' | 'keys' | 'screen' | 'settings' | 'log';

const TABS: { id: Tab; label: string; feature?: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'lighting', label: 'Lighting', feature: 'lighting' },
  { id: 'perkey', label: 'Per-key RGB', feature: 'perkey' },
  { id: 'keys', label: 'Keys', feature: 'keymap' },
  { id: 'screen', label: 'Screen', feature: 'screen' },
  { id: 'settings', label: 'Settings' },
  { id: 'log', label: 'Log' },
];

const isLinux = /linux/i.test(api.os) && !/android/i.test(api.os);

export function App() {
  const [devices, setDevices] = useState<DeviceStatus[]>([]);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [tab, setTab] = useState<Tab>(() => (TABS.find((t) => `#${t.id}` === location.hash)?.id ?? 'overview'));
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);

  const device = devices[0] ?? null;
  const model = (device && modelById(device.modelId)) || MODELS[0];
  const [profile, patch] = useProfile(model);

  useEffect(() => {
    const offs = [
      api.onDevices(setDevices),
      api.onLog((e) => setLog((l) => [...l.slice(-999), e])),
    ];
    void api.list().then(setDevices);
    return () => offs.forEach((f) => f());
  }, []);

  // Sync the screen clock once each time a keyboard connects (as AulaToolkit does): the keyboard
  // loses or drifts its time, and the clock page shows whatever it was last given.
  const synced = useRef<string | null>(null);
  const deviceKey = device?.key ?? null;
  useEffect(() => {
    if (!deviceKey) { synced.current = null; return; }
    if (synced.current === deviceKey || !model.features.clock) return;
    synced.current = deviceKey;
    api.call(deviceKey, 'syncTime').catch(() => { synced.current = null; });
  }, [deviceKey, model]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.ok ? 2500 : 8000);
    return () => clearTimeout(t);
  }, [toast]);

  const run = useCallback(async (label: string, method: string, ...args: unknown[]) => {
    if (!device) { setToast({ ok: false, text: 'No keyboard connected' }); return RUN_FAILED; }
    setBusy(label);
    try {
      const r = await api.call(device.key, method, ...args);
      setToast({ ok: true, text: `${label} — done` });
      return r;
    } catch (e) {
      setToast({ ok: false, text: `${label} failed: ${e instanceof Error ? e.message : String(e)}` });
      return RUN_FAILED;
    } finally { setBusy(null); }
  }, [device]);

  const props = { model, device, profile, patch, run };

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">AULA <b>Studio</b></div>
        <div className={`conn ${device ? 'on' : 'off'}`}>
          <span className="dot" />
          <div>
            <div>{device ? model.name : 'No keyboard'}</div>
            <div className="small muted">{device ? `${device.link.toUpperCase()}${device.battery != null ? ` · ${device.battery}%` : ''}` : isWeb ? 'Click Connect' : 'Searching…'}</div>
          </div>
        </div>
        <nav>
          {TABS.filter((t) => !t.feature || model.features[t.feature]).map((t) => (
            <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>{t.label}</button>
          ))}
        </nav>
        <div className="sidebar-foot">
          {isWeb && <button className="primary" disabled={!webHidAvailable} onClick={() => api.requestAccess?.().catch((e) => setToast({ ok: false, text: String(e) }))}>Connect keyboard</button>}
          <button onClick={() => void api.rescan()}>Rescan</button>
        </div>
      </aside>

      <main>
        {!device && (
          <div className="banner">
            {isWeb && !webHidAvailable ? (
              <>This browser has no WebHID. Use Chrome, Edge or Opera on desktop, or the AULA Studio desktop app.</>
            ) : isWeb ? (
              <>Click <b>Connect keyboard</b> and pick your AULA keyboard (USB cable or 2.4 GHz dongle). You can still look around: changes are kept and can be written once a keyboard is connected.</>
            ) : (
              <>Plug in the keyboard with the USB cable, or plug in the 2.4 GHz dongle with the keyboard switched to 2.4G mode. Bluetooth cannot be configured.</>
            )}
            {isLinux && <div className="small">Linux: access needs a udev rule. Run <code>scripts/install-udev.sh</code> (or copy <code>70-aula.rules</code> to <code>/etc/udev/rules.d/</code>), then replug.</div>}
          </div>
        )}
        {tab === 'overview' && <OverviewPanel {...props} />}
        {tab === 'lighting' && <LightingPanel {...props} />}
        {tab === 'perkey' && <PerKeyPanel {...props} />}
        {tab === 'keys' && <KeysPanel {...props} />}
        {tab === 'screen' && <ScreenPanel {...props} />}
        {tab === 'settings' && <SettingsPanel {...props} />}
        {tab === 'log' && <LogPanel log={log} />}
      </main>

      {(busy || toast) && (
        <div className={`toast ${busy ? 'busy' : toast?.ok ? 'ok' : 'err'}`} role="status">{busy ? `${busy}…` : toast?.text}</div>
      )}
    </div>
  );
}
