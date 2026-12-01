// SPDX-FileCopyrightText: 2026 tshihad
// SPDX-License-Identifier: MIT
// Turns an image or animated GIF/WebP/APNG into RGB565 frames the keyboard's TFT accepts:
// exactly width x height, at most `maxFrames` frames, every frame shown 30..500 ms.
// Uses the WebCodecs ImageDecoder (Chromium: Electron and Chrome/Edge) for animations.
import type { ScreenFrame } from '../../../core/types';
import { SCREEN_MAX_DELAY_MS, SCREEN_MIN_DELAY_MS, clampScreenDelay, rgb565 } from '../../../core/protocol/aula04';
import { fitFrames } from '../../../core/screenFrames';

export type Fit = 'cover' | 'contain';

/** Input limits, to keep decoding memory and time reasonable (output is always resized). */
export const MAX_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_SOURCE_FRAMES = 3000;

export interface PreparedImage {
  frames: ScreenFrame[];
  /** Preview data URLs, one per frame. */
  previews: string[];
  /** Frames in the source file. */
  sourceFrames: number;
  /** True when frames were merged or retimed to fit the screen's limits. */
  resampled: boolean;
  /** Bytes that will be sent to the keyboard. */
  uploadBytes: number;
}

interface Decoder {
  tracks: { ready: Promise<void>; selectedTrack?: { frameCount: number } };
  decode(o: { frameIndex: number }): Promise<{ image: VideoFrame }>;
  close(): void;
}
type DecoderCtor = new (o: { data: ArrayBuffer; type: string }) => Decoder;

function draw(ctx: CanvasRenderingContext2D, src: CanvasImageSource, sw: number, sh: number, w: number, h: number, fit: Fit): void {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);
  const scale = fit === 'cover' ? Math.max(w / sw, h / sh) : Math.min(w / sw, h / sh);
  const dw = sw * scale, dh = sh * scale;
  ctx.drawImage(src, (w - dw) / 2, (h - dh) / 2, dw, dh);
}

/** GIFs with a 0 or 10 ms delay are shown at 100 ms by browsers; do the same. */
const sourceDelay = (durationUs: number | null): number => {
  const ms = Math.round((durationUs ?? 100_000) / 1000);
  return ms <= 10 ? 100 : ms;
};

export async function prepareImage(
  file: File,
  s: { width: number; height: number; maxFrames: number; headLength: number; chunk: number },
  fit: Fit,
): Promise<PreparedImage> {
  if (file.size > MAX_FILE_BYTES) throw new Error(`File is ${(file.size / 1048576).toFixed(1)} MB; the limit is ${MAX_FILE_BYTES / 1048576} MB`);
  const { width: w, height: h } = s;
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const frames: ScreenFrame[] = [];
  const previews: string[] = [];
  const grab = (delayMs: number): void => {
    frames.push({ pixels: rgb565(ctx.getImageData(0, 0, w, h).data, w, h), delayMs: clampScreenDelay(delayMs) });
    previews.push(canvas.toDataURL());
  };
  const result = (sourceFrames: number, resampled: boolean): PreparedImage => {
    const chunks = Math.ceil((s.headLength + frames.length * w * h * 2) / s.chunk);
    return { frames, previews, sourceFrames, resampled, uploadBytes: chunks * s.chunk };
  };

  const Ctor = (globalThis as unknown as { ImageDecoder?: DecoderCtor }).ImageDecoder;
  if (Ctor && /gif|webp|png|apng/i.test(file.type)) {
    const dec = new Ctor({ data: await file.arrayBuffer(), type: file.type });
    try {
      await dec.tracks.ready;
      const count = dec.tracks.selectedTrack?.frameCount ?? 1;
      if (count > MAX_SOURCE_FRAMES) throw new Error(`Animation has ${count} frames; the limit is ${MAX_SOURCE_FRAMES}`);
      if (count > 1) {
        // Pass 1: timings only. Pass 2: render just the frames the plan keeps.
        const timings: { delayMs: number }[] = [];
        for (let i = 0; i < count; i++) {
          const { image } = await dec.decode({ frameIndex: i });
          timings.push({ delayMs: sourceDelay(image.duration) });
          image.close();
        }
        const plan = fitFrames(timings, s.maxFrames, SCREEN_MIN_DELAY_MS);
        for (const p of plan) {
          const { image } = await dec.decode({ frameIndex: p.index });
          draw(ctx, image, image.displayWidth, image.displayHeight, w, h, fit);
          image.close();
          grab(p.delayMs);
        }
        const retimed = plan.length !== count || plan.some((p, i) => p.delayMs !== timings[i]?.delayMs || p.delayMs > SCREEN_MAX_DELAY_MS);
        return result(count, retimed);
      }
    } finally { dec.close(); }
  }

  const bmp = await createImageBitmap(file);
  draw(ctx, bmp, bmp.width, bmp.height, w, h, fit);
  bmp.close();
  grab(SCREEN_MAX_DELAY_MS); // a single frame: its delay does not matter, but must be in range
  return result(1, false);
}
