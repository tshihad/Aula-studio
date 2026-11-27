// SPDX-FileCopyrightText: 2026 tshihad
// SPDX-License-Identifier: MIT
// Turns an image or animated GIF/WebP into RGB565 frames sized for the keyboard's TFT.
// Uses the WebCodecs ImageDecoder (Chromium: Electron and Chrome/Edge) for animations.
import type { ScreenFrame } from '../../../core/types';
import { rgb565 } from '../../../core/protocol/aula04';

export type Fit = 'cover' | 'contain';

export interface PreparedImage {
  frames: ScreenFrame[];
  /** Preview data URLs, one per frame (capped). */
  previews: string[];
  truncated: boolean;
}

interface Decoder {
  tracks: { ready: Promise<void>; selectedTrack?: { frameCount: number } };
  decode(o: { frameIndex: number }): Promise<{ image: VideoFrame }>;
  close(): void;
}
type DecoderCtor = new (o: { data: ReadableStream | ArrayBuffer; type: string }) => Decoder;

function draw(ctx: CanvasRenderingContext2D, src: CanvasImageSource, sw: number, sh: number, w: number, h: number, fit: Fit): void {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);
  const scale = fit === 'cover' ? Math.max(w / sw, h / sh) : Math.min(w / sw, h / sh);
  const dw = sw * scale, dh = sh * scale;
  ctx.drawImage(src, (w - dw) / 2, (h - dh) / 2, dw, dh);
}

export async function prepareImage(file: File, w: number, h: number, maxFrames: number, fit: Fit): Promise<PreparedImage> {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const frames: ScreenFrame[] = [];
  const previews: string[] = [];
  const grab = (delayMs: number): void => {
    const px = ctx.getImageData(0, 0, w, h).data;
    frames.push({ pixels: rgb565(px, w, h), delayMs });
    if (previews.length < 200) previews.push(canvas.toDataURL());
  };

  const Ctor = (globalThis as unknown as { ImageDecoder?: DecoderCtor }).ImageDecoder;
  if (Ctor && /gif|webp|png|apng/i.test(file.type)) {
    const dec = new Ctor({ data: await file.arrayBuffer(), type: file.type });
    try {
      await dec.tracks.ready;
      const count = dec.tracks.selectedTrack?.frameCount ?? 1;
      for (let i = 0; i < Math.min(count, maxFrames); i++) {
        const { image } = await dec.decode({ frameIndex: i });
        draw(ctx, image, image.displayWidth, image.displayHeight, w, h, fit);
        grab(Math.max(20, (image.duration ?? 100_000) / 1000));
        image.close();
      }
      return { frames, previews, truncated: count > maxFrames };
    } finally { dec.close(); }
  }

  const bmp = await createImageBitmap(file);
  draw(ctx, bmp, bmp.width, bmp.height, w, h, fit);
  grab(1000);
  bmp.close();
  return { frames, previews, truncated: false };
}
