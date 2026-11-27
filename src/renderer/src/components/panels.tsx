// SPDX-FileCopyrightText: 2026 tshihad
// SPDX-License-Identifier: MIT
import { useEffect, useMemo, useRef, useState } from 'react';
import type { DeviceModel, DeviceStatus, KeyAction, KeyboardProfile, KeyDef, LogEntry, RGB } from '../../../core/types';
import { CAP } from '../../../core/types';
import { MEDIA_ACTIONS, MOUSE_ACTIONS, MODIFIERS, SHORTCUTS, hidFromDomCode, hidName, modsLabel } from '../../../core/keycodes';
import { KeyboardView } from './KeyboardView';
import { fromHex, toHex } from '../lib/color';
import { prepareImage, type Fit, type PreparedImage } from '../lib/image';
import { api, isWeb } from '../lib/api';

export interface PanelProps {
  model: DeviceModel;
  device: DeviceStatus | null;
  profile: KeyboardProfile;
  patch: (p: Partial<KeyboardProfile>) => void;
  /** Runs a device call, showing progress/errors in the status bar. */
  run: (label: string, method: string, ...args: unknown[]) => Promise<unknown>;
}

// ---------------------------------------------------------------- Overview
export function OverviewPanel({ model, device, run }: PanelProps) {
  return (
    <section className="panel">
      <h1>{model.brand} {model.name}</h1>
      <p className="muted">{model.tagline}</p>
      <div className="cards">
        <div className="card">
          <div className="card-label">Connection</div>
          <div className="card-value">{device ? device.link.toUpperCase() : 'Not connected'}</div>
          <div className="muted small">{device?.productName ?? '—'}</div>
        </div>
        <div className="card">
          <div className="card-label">Battery</div>
          <div className="card-value">{device?.battery != null ? `${device.battery}%` : device?.charging ? 'Charging' : '—'}</div>
          <div className="muted small">{device?.link === 'usb' ? 'Not reported over USB' : device?.batteryAt ? `read ${new Date(device.batteryAt).toLocaleTimeString()}` : ''}</div>
          {device?.battery != null && <div className="meter"><div style={{ width: `${device.battery}%` }} /></div>}
        </div>
        <div className="card">
          <div className="card-label">Clock</div>
          <div className="card-value">Screen clock</div>
          <button disabled={!device} onClick={() => void run('Syncing clock', 'syncTime')}>Sync with this computer</button>
        </div>
      </div>
      <h2>Specifications</h2>
      <dl className="specs">
        {model.specs.map((s) => (<div key={s.label}><dt>{s.label}</dt><dd>{s.value}</dd></div>))}
      </dl>
    </section>
  );
}

// ---------------------------------------------------------------- Lighting
export function LightingPanel({ model, device, profile, patch, run }: PanelProps) {
  const l = profile.lighting;
  const mode = model.lightModes.find((m) => m.mode === l.mode) ?? model.lightModes[0];
  const caps = mode.caps;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const update = (p: Partial<typeof l>): void => {
    const next = { ...l, ...p };
    patch({ lighting: next });
    if (!device) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void run('Applying lighting', 'setLighting', next), 250);
  };

  return (
    <section className="panel">
      <h1>Lighting</h1>
      <p className="muted">Changes are sent to the keyboard as you make them and saved in its memory.</p>
      <div className="mode-grid">
        {model.lightModes.map((m) => (
          <button key={m.mode} className={`mode${m.mode === l.mode ? ' active' : ''}`} onClick={() => update({ mode: m.mode })}>{m.name}</button>
        ))}
      </div>
      <div className="controls">
        {caps & CAP.COLOR ? (
          <label className="row">Colour
            <input type="color" value={toHex(l.color)} disabled={!!(caps & CAP.COLORFUL) && l.colorful} onChange={(e) => update({ color: fromHex(e.target.value) })} />
          </label>
        ) : null}
        {caps & CAP.COLORFUL ? (
          <label className="row"><input type="checkbox" checked={l.colorful} onChange={(e) => update({ colorful: e.target.checked })} /> Rainbow colours</label>
        ) : null}
        {caps & CAP.BRIGHTNESS ? (
          <label className="row">Brightness <input type="range" min={0} max={model.lightRange.brightness} value={l.brightness} onChange={(e) => update({ brightness: +e.target.value })} /><span className="val">{l.brightness}</span></label>
        ) : null}
        {caps & CAP.SPEED ? (
          <label className="row">Speed <input type="range" min={0} max={model.lightRange.speed} value={l.speed} onChange={(e) => update({ speed: +e.target.value })} /><span className="val">{l.speed}</span></label>
        ) : null}
        {caps & (CAP.DIR_LR | CAP.DIR_UD) ? (
          <label className="row">Direction
            <select value={l.direction} onChange={(e) => update({ direction: +e.target.value })}>
              {caps & CAP.DIR_LR ? <><option value={0}>Left → right</option><option value={1}>Right → left</option></> : null}
              {caps & CAP.DIR_UD ? <><option value={2}>Top → bottom</option><option value={3}>Bottom → top</option></> : null}
            </select>
          </label>
        ) : null}
      </div>

      {model.features.bar && model.barModes && (
        <>
          <h2>Side light bar</h2>
          <div className="mode-grid">
            {model.barModes.map((b) => (
              <button key={b.mode} className={`mode${profile.barMode === b.mode ? ' active' : ''}`}
                onClick={() => { patch({ barMode: b.mode }); if (device) void run('Setting side bar', 'setBarLight', b.mode); }}>{b.name}</button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- Per-key RGB
const SWATCHES = ['#ff0000', '#ff7a00', '#ffd400', '#00ff3c', '#00e5ff', '#0050ff', '#9b30ff', '#ff00c8', '#ffffff', '#000000'];

export function PerKeyPanel({ model, device, profile, patch, run }: PanelProps) {
  const [brush, setBrush] = useState<RGB>([0, 229, 255]);
  const painting = useRef(false);
  const colors = profile.perKey;
  useEffect(() => { const up = (): void => { painting.current = false; }; window.addEventListener('mouseup', up); return () => window.removeEventListener('mouseup', up); }, []);

  const paint = (k: KeyDef): void => patch({ perKey: { ...colors, [k.code]: brush } });
  const fillAll = (c: RGB): void => patch({ perKey: Object.fromEntries(model.layout.map((k) => [k.code, c])) });

  return (
    <section className="panel">
      <h1>Per-key colours</h1>
      <p className="muted">Pick a colour, then click or drag across keys. Writing switches the keyboard to its custom (per-key) effect.</p>
      <div className="toolbar">
        <input type="color" value={toHex(brush)} onChange={(e) => setBrush(fromHex(e.target.value))} aria-label="Brush colour" />
        {SWATCHES.map((s) => (
          <button key={s} className={`swatch${toHex(brush) === s ? ' active' : ''}`} style={{ background: s }} title={s} onClick={() => setBrush(fromHex(s))} />
        ))}
        <span className="spacer" />
        <button onClick={() => fillAll(brush)}>Fill all</button>
        <button onClick={() => patch({ perKey: {} })}>Clear</button>
        {device?.link === 'usb' && (
          <button onClick={async () => { const c = await run('Reading LEDs', 'readUserLight'); if (c) patch({ perKey: c as Record<number, RGB> }); }}>Read from keyboard</button>
        )}
        <button className="primary" disabled={!device} onClick={() => void run('Writing per-key colours', 'setUserLight', colors, profile.lighting.brightness)}>Write to keyboard</button>
      </div>
      <KeyboardView
        keys={model.layout}
        colors={colors}
        onKey={(k, e) => { e.preventDefault(); painting.current = true; paint(k); }}
        onKeyEnter={(k) => { if (painting.current) paint(k); }}
      />
    </section>
  );
}

// ---------------------------------------------------------------- Key remapping
const describe = (a: KeyAction | undefined): string | undefined => {
  switch (a?.type) {
    case undefined: case 'default': return undefined;
    case 'disable': return '⦸';
    case 'key': return [modsLabel(a.mods), hidName(a.code)].filter(Boolean).join('+');
    case 'mouse': return MOUSE_ACTIONS.find((m) => m.id === a.id)?.name ?? 'Mouse';
    case 'media': return MEDIA_ACTIONS.find((m) => m.usage === a.usage)?.name ?? 'Media';
    case 'macro': return `M${a.index + 1}`;
  }
};

export function KeysPanel({ model, device, profile, patch, run }: PanelProps) {
  const [layer, setLayer] = useState<'base' | 'fn'>('base');
  const [sel, setSel] = useState<KeyDef | null>(null);
  const [capturing, setCapturing] = useState(false);
  const map = layer === 'base' ? profile.keymap : profile.fnKeymap;
  const setMap = (m: Record<number, KeyAction>): void => patch(layer === 'base' ? { keymap: m } : { fnKeymap: m });
  const assign = (a: KeyAction): void => {
    if (!sel) return;
    const next = { ...map };
    if (a.type === 'default') delete next[sel.code]; else next[sel.code] = a;
    setMap(next);
  };

  useEffect(() => {
    if (!capturing) return;
    // A normal key (plus held modifiers) is taken on keydown; a modifier on its own on keyup.
    const h = (e: KeyboardEvent): void => {
      e.preventDefault();
      const code = hidFromDomCode(e.code);
      if (code === undefined) return;
      const isMod = code >= 0xe0 && code <= 0xe7;
      if (isMod !== (e.type === 'keyup')) return;
      const mods = isMod ? 0 : (e.ctrlKey ? 0x01 : 0) | (e.shiftKey ? 0x02 : 0) | (e.altKey ? 0x04 : 0) | (e.metaKey ? 0x08 : 0);
      assign({ type: 'key', code, mods });
      setCapturing(false);
    };
    window.addEventListener('keydown', h);
    window.addEventListener('keyup', h);
    return () => { window.removeEventListener('keydown', h); window.removeEventListener('keyup', h); };
  });

  const changed = useMemo(() => new Set(Object.keys(map).map(Number)), [map]);

  return (
    <section className="panel">
      <h1>Key assignments</h1>
      <div className="toolbar">
        <div className="seg">
          <button className={layer === 'base' ? 'active' : ''} onClick={() => setLayer('base')}>Base layer</button>
          {model.features.fnLayer && <button className={layer === 'fn' ? 'active' : ''} onClick={() => setLayer('fn')}>Fn layer</button>}
        </div>
        <span className="spacer" />
        <button onClick={() => setMap({})}>Reset layer</button>
        <button className="primary" disabled={!device} onClick={() => void run(`Writing ${layer} keymap`, 'setKeymap', layer, map)}>Write to keyboard</button>
      </div>
      <KeyboardView keys={model.layout} selected={sel ? new Set([sel.code]) : undefined} marked={changed}
        onKey={(k) => { setSel(k); setCapturing(false); }} sub={(k) => describe(map[k.code])} />
      {sel ? (
        <div className="assign">
          <h2>{sel.name} <span className="muted small">→ {describe(map[sel.code]) ?? 'default'}</span></h2>
          <div className="assign-grid">
            <div>
              <h3>Key</h3>
              <button className={capturing ? 'primary' : ''} onClick={() => setCapturing(!capturing)}>{capturing ? 'Press a key combination…' : 'Record a key'}</button>
              <select value="" onChange={(e) => { const s = SHORTCUTS[+e.target.value]; if (s) assign({ type: 'key', code: s.code, mods: s.mods }); }}>
                <option value="">Shortcut…</option>
                {SHORTCUTS.map((s, i) => <option key={s.name} value={i}>{s.name}</option>)}
              </select>
              <div className="mods">
                {MODIFIERS.slice(0, 4).map(([n, bit]) => {
                  const a = map[sel.code];
                  return <label key={n}><input type="checkbox" disabled={a?.type !== 'key'} checked={a?.type === 'key' && !!(a.mods & bit)}
                    onChange={() => a?.type === 'key' && assign({ ...a, mods: a.mods ^ bit })} /> {n}</label>;
                })}
              </div>
            </div>
            <div>
              <h3>Media</h3>
              <select value="" onChange={(e) => e.target.value && assign({ type: 'media', usage: +e.target.value })}>
                <option value="">Choose…</option>
                {MEDIA_ACTIONS.map((m) => <option key={m.usage} value={m.usage}>{m.name}</option>)}
              </select>
              <h3>Mouse</h3>
              <select value="" onChange={(e) => e.target.value && assign({ type: 'mouse', id: +e.target.value })}>
                <option value="">Choose…</option>
                {MOUSE_ACTIONS.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </div>
            <div>
              <h3>Other</h3>
              <button onClick={() => assign({ type: 'disable' })}>Disable key</button>
              <button onClick={() => assign({ type: 'default' })}>Restore default</button>
            </div>
          </div>
        </div>
      ) : <p className="muted">Click a key to change what it does.</p>}
    </section>
  );
}

// ---------------------------------------------------------------- Screen
export function ScreenPanel({ model, device, run }: PanelProps) {
  const s = model.screen!;
  const [img, setImg] = useState<PreparedImage | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [fit, setFit] = useState<Fit>('cover');
  const [frame, setFrame] = useState(0);
  const [progress, setProgress] = useState<number | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => api.onProgress((p) => setProgress(p.done >= p.total ? null : Math.round((p.done / p.total) * 100))), []);
  useEffect(() => {
    if (!file) return;
    setErr('');
    prepareImage(file, s.width, s.height, s.maxFrames, fit).then((r) => { setImg(r); setFrame(0); }).catch((e) => setErr(String(e)));
  }, [file, fit, s]);
  useEffect(() => {
    if (!img || img.frames.length < 2) return;
    const t = setTimeout(() => setFrame((f) => (f + 1) % img.previews.length), img.frames[frame]?.delayMs ?? 100);
    return () => clearTimeout(t);
  }, [img, frame]);

  return (
    <section className="panel">
      <h1>Screen</h1>
      <p className="muted">Upload a picture or animated GIF to the {s.width}×{s.height} display (up to {s.maxFrames} frames). Needs the USB cable.</p>
      <div className="screen-layout">
        <div className="tft" style={{ aspectRatio: `${s.width} / ${s.height}` }}>
          {img ? <img src={img.previews[frame]} alt="Screen preview" /> : <span className="muted small">No image</span>}
        </div>
        <div className="controls">
          <label className="row">Image <input type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/bmp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
          <label className="row">Fit
            <select value={fit} onChange={(e) => setFit(e.target.value as Fit)}>
              <option value="cover">Fill (crop)</option>
              <option value="contain">Fit (letterbox)</option>
            </select>
          </label>
          {img && <p className="small muted">{img.frames.length} frame{img.frames.length > 1 ? 's' : ''}{img.truncated ? ` (cut to ${s.maxFrames})` : ''}</p>}
          {err && <p className="error">{err}</p>}
          <button className="primary" disabled={!img || device?.link !== 'usb' || progress !== null}
            onClick={() => img && void run('Uploading to screen', 'uploadScreen', img.frames)}>
            {progress !== null ? `Uploading… ${progress}%` : 'Upload to keyboard'}
          </button>
          {device && device.link !== 'usb' && <p className="small muted">Connect the USB cable to update the screen.</p>}
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- Settings
export function SettingsPanel({ model, device, profile, patch, run }: PanelProps) {
  const set = (key: string, v: number): void => {
    const next = { ...profile.settings, [key]: v };
    patch({ settings: next });
    if (device) void run('Saving settings', 'setSettings', next);
  };
  return (
    <section className="panel">
      <h1>Keyboard settings</h1>
      <div className="controls">
        {(model.settings ?? []).map((s) => (
          s.type === 'check' ? (
            <label key={s.key} className="row"><input type="checkbox" checked={!!profile.settings[s.key]} onChange={(e) => set(s.key, e.target.checked ? 1 : 0)} /> {s.label}</label>
          ) : (
            <label key={s.key} className="row">{s.label}
              <select value={profile.settings[s.key] ?? s.default} onChange={(e) => set(s.key, +e.target.value)}>
                {s.options!.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
              </select>
            </label>
          )
        ))}
      </div>
      <h2>Maintenance</h2>
      <div className="toolbar">
        <button disabled={!device} onClick={() => void run('Syncing clock', 'syncTime')}>Sync clock</button>
        <button disabled={!device} onClick={() => { if (confirm('Reset key maps, macros, settings and lighting to factory defaults?')) void run('Resetting keyboard', 'factoryReset'); }}>Factory reset</button>
      </div>
      <h2>Backup</h2>
      <div className="toolbar">
        <button onClick={() => {
          const blob = new Blob([JSON.stringify({ model: model.id, profile }, null, 2)], { type: 'application/json' });
          const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${model.id}-profile.json`; a.click();
        }}>Export profile</button>
        <label className="button">Import profile
          <input type="file" accept="application/json" hidden onChange={async (e) => {
            const f = e.target.files?.[0]; if (!f) return;
            try { const j = JSON.parse(await f.text()); if (j.model !== model.id) throw new Error('Profile is for another model'); patch(j.profile); }
            catch (x) { alert(String(x)); }
          }} />
        </label>
      </div>
      <p className="muted small">Running in the {isWeb ? 'browser (WebHID)' : 'desktop app'} · {api.os}</p>
    </section>
  );
}

// ---------------------------------------------------------------- Log
export function LogPanel({ log }: { log: LogEntry[] }) {
  return (
    <section className="panel">
      <h1>HID log</h1>
      <p className="muted">Raw traffic with the keyboard: → / ← over USB, ⇢ / ⇠ over 2.4 GHz.</p>
      <pre className="log">{log.map((e) => `${new Date(e.t).toLocaleTimeString()}  ${e.dir}  ${e.text}`).join('\n') || 'Nothing yet.'}</pre>
    </section>
  );
}
