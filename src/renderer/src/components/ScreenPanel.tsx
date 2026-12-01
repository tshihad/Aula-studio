// SPDX-FileCopyrightText: 2026 tshihad
// SPDX-License-Identifier: MIT
import { useCallback, useEffect, useState } from 'react';
import { MAX_FILE_BYTES, prepareImage, type Fit, type PreparedImage } from '../lib/image';
import { SCREEN_MAX_DELAY_MS, SCREEN_MIN_DELAY_MS } from '../../../core/protocol/aula04';
import { listScreens, newId, removeScreen, saveScreen, setNormalScreen, type ScreenEntry } from '../lib/screenLibrary';
import { api } from '../lib/api';
import { RUN_FAILED, type PanelProps } from './panels';

interface Draft { file: Blob; name: string; type: string; fit: Fit; entryId?: string }

export function ScreenPanel({ model, device, run }: PanelProps) {
  const s = model.screen!;
  const [library, setLibrary] = useState<ScreenEntry[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [img, setImg] = useState<PreparedImage | null>(null);
  const [frame, setFrame] = useState(0);
  const [progress, setProgress] = useState<number | null>(null);
  const [err, setErr] = useState('');

  const reload = useCallback(() => listScreens(model.id).then(setLibrary).catch((e) => setErr(String(e))), [model.id]);
  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => api.onProgress((p) => setProgress(p.done >= p.total ? null : Math.round((p.done / p.total) * 100))), []);

  // Convert the draft into frames whenever it (or its fit) changes.
  useEffect(() => {
    if (!draft) { setImg(null); return; }
    let cancelled = false;
    setErr(''); setImg(null);
    const f = new File([draft.file], draft.name, { type: draft.type });
    prepareImage(f, s, draft.fit)
      .then((r) => { if (!cancelled) { setImg(r); setFrame(0); } })
      .catch((e) => { if (!cancelled) setErr(e instanceof Error ? e.message : String(e)); });
    return () => { cancelled = true; };
  }, [draft, s]);

  // Animate the preview.
  useEffect(() => {
    if (!img || img.frames.length < 2) return;
    const t = setTimeout(() => setFrame((f) => (f + 1) % img.previews.length), img.frames[frame]?.delayMs ?? 100);
    return () => clearTimeout(t);
  }, [img, frame]);

  const normal = library.find((e) => e.isNormal);
  const canUpload = device?.link === 'usb' && progress === null;
  const busy = progress !== null;

  /** The keyboard holds one screen: mark `id` as the one on it and clear the others. */
  const markUploaded = async (id: string): Promise<void> => {
    for (const e of await listScreens(model.id)) {
      if (e.id === id) await saveScreen({ ...e, lastUploaded: Date.now() });
      else if (e.lastUploaded) await saveScreen({ ...e, lastUploaded: undefined });
    }
    await reload();
  };

  /** Saves the draft to the library if new, then uploads it. */
  const uploadDraft = async (): Promise<void> => {
    if (!draft || !img) return;
    const id = draft.entryId ?? newId();
    const prev = library.find((e) => e.id === id);
    const entry: ScreenEntry = {
      id, modelId: model.id, name: draft.name, type: draft.type, file: draft.file, fit: draft.fit,
      thumb: img.previews[0], frames: img.frames.length, addedAt: prev?.addedAt ?? Date.now(), isNormal: prev?.isNormal,
    };
    await saveScreen(entry);
    setDraft({ ...draft, entryId: id });
    await reload();
    const r = await run('Uploading to screen', 'uploadScreen', img.frames);
    if (r !== RUN_FAILED) await markUploaded(id);
  };

  /** Uploads a library entry directly (used by Reset to normal screen). */
  const uploadEntry = async (e: ScreenEntry): Promise<void> => {
    setErr('');
    try {
      const prepared = await prepareImage(new File([e.file], e.name, { type: e.type }), s, e.fit);
      const r = await run(`Uploading “${e.name}”`, 'uploadScreen', prepared.frames);
      if (r !== RUN_FAILED) await markUploaded(e.id);
    } catch (x) { setErr(x instanceof Error ? x.message : String(x)); }
  };

  const edit = (e: ScreenEntry): void => setDraft({ file: e.file, name: e.name, type: e.type, fit: e.fit, entryId: e.id });

  return (
    <section className="panel">
      <h1>Screen</h1>

      <div className="normal-bar">
        <div>
          <div className="card-label">Normal screen</div>
          {normal
            ? <div className="normal-name"><img src={normal.thumb} alt="" />{normal.name}</div>
            : <div className="small muted">Not set. Mark a saved screen below with ★ to use it here.</div>}
        </div>
        <button className="primary" disabled={!normal || !canUpload} onClick={() => normal && void uploadEntry(normal)}>Reset to normal screen</button>
      </div>
      <p className="small muted">
        The keyboard can’t send its picture back and has no “restore default” command. To get the original AULA animation back,
        import its file (it comes with AULA’s official S75 Pro driver) and mark it ★. The clock/date page is a separate page that you choose on the keyboard.
        The app syncs its time automatically.
      </p>

      <h2>Custom screen</h2>
      <div className="screen-layout">
        <div className="tft" style={{ aspectRatio: `${s.width} / ${s.height}` }}>
          {img ? <img src={img.previews[frame]} alt="Screen preview" /> : <span className="muted small">{draft && !err ? 'Preparing…' : 'No image'}</span>}
        </div>
        <div className="controls">
          <label className="row">GIF or picture
            <input type="file" accept="image/gif,image/png,image/jpeg,image/webp,image/bmp"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) setDraft({ file: f, name: f.name, type: f.type, fit: draft?.fit ?? 'cover' }); e.target.value = ''; }} />
          </label>
          <label className="row">Fit
            <select value={draft?.fit ?? 'cover'} disabled={!draft} onChange={(e) => draft && setDraft({ ...draft, fit: e.target.value as Fit })}>
              <option value="cover">Fill (crop)</option>
              <option value="contain">Fit (letterbox)</option>
            </select>
          </label>
          {img && (
            <p className="small muted">
              {img.frames.length} frame{img.frames.length > 1 ? 's' : ''}
              {img.resampled ? ` (resampled from ${img.sourceFrames} to fit the screen’s limits)` : ''}
              {' · '}{(img.uploadBytes / 1048576).toFixed(1)} MB to send
            </p>
          )}
          {err && <p className="error">{err}</p>}
          <div className="toolbar tight">
            <button className="primary" disabled={!img || !canUpload} onClick={() => void uploadDraft()}>
              {busy ? `Uploading… ${progress}%` : 'Upload to keyboard'}
            </button>
            <button disabled={!img || busy} onClick={async () => {
              if (!draft || !img) return;
              const id = draft.entryId ?? newId();
              const prev = library.find((e) => e.id === id);
              await saveScreen({ id, modelId: model.id, name: draft.name, type: draft.type, file: draft.file, fit: draft.fit, thumb: img.previews[0], frames: img.frames.length, addedAt: prev?.addedAt ?? Date.now(), isNormal: prev?.isNormal, lastUploaded: prev?.lastUploaded });
              setDraft({ ...draft, entryId: id });
              await reload();
            }}>Save to library only</button>
          </div>
          {device && device.link !== 'usb' && <p className="small muted">Connect the USB cable to update the screen.</p>}
          <ul className="small muted limits">
            <li>Any size is scaled to {s.width}×{s.height}. Files up to {MAX_FILE_BYTES / 1048576} MB.</li>
            <li>At most {s.maxFrames} frames, each shown {SCREEN_MIN_DELAY_MS}–{SCREEN_MAX_DELAY_MS} ms. Longer or faster GIFs are resampled to fit, keeping their speed.</li>
            <li>Large GIFs take a while to upload. Keep the cable connected until it finishes.</li>
          </ul>
        </div>
      </div>

      <h2>Saved screens</h2>
      {library.length === 0 ? <p className="muted small">Screens you upload or save appear here.</p> : (
        <div className="library">
          {library.map((e) => (
            <div key={e.id} className={`lib-item${draft?.entryId === e.id ? ' active' : ''}`}>
              <button className="lib-thumb" onClick={() => edit(e)} title="Open in the editor"><img src={e.thumb} alt="" /></button>
              <div className="lib-name" title={e.name}>{e.isNormal ? '★ ' : ''}{e.name}</div>
              <div className="small muted">{e.frames} frame{e.frames > 1 ? 's' : ''}{e.lastUploaded ? ' · on keyboard' : ''}</div>
              <div className="lib-actions">
                <button disabled={!canUpload} onClick={() => void uploadEntry(e)} title="Upload to keyboard">Upload</button>
                <button onClick={async () => { await setNormalScreen(model.id, e.isNormal ? null : e.id); await reload(); }}
                  title={e.isNormal ? 'Stop using as normal screen' : 'Use as normal screen'} aria-pressed={!!e.isNormal}>{e.isNormal ? '★' : '☆'}</button>
                <button onClick={async () => {
                  if (!confirm(`Remove “${e.name}” from the library? (The keyboard keeps whatever it shows now.)`)) return;
                  await removeScreen(e.id); if (draft?.entryId === e.id) setDraft(null); await reload();
                }} title="Remove from library">✕</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
