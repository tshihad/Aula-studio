// Platform-neutral HID abstraction.
//
// The device core only talks to these interfaces. Two backends implement them:
//   - node-hid (Electron main process and the CLI) — Windows, macOS, Linux
//   - WebHID   (browser build, Chrome / Edge)
//
// Conventions every backend must follow, so drivers behave the same everywhere:
//   - `getFeature` returns the report payload WITHOUT the report-id byte;
//   - `sendFeature` / `write` take the payload WITHOUT the report-id byte;
//   - input reports are delivered WITHOUT the report-id byte for unnumbered reports.

export interface HidInfo {
  /** Opaque, backend-specific identifier (a path for node-hid). */
  id: string;
  vendorId: number;
  productId: number;
  product?: string;
  usagePage?: number;
  usage?: number;
  /** USB interface number when the backend can tell. */
  interface?: number;
}

export interface HidConnection {
  readonly info: HidInfo;
  sendFeature(reportId: number, data: Uint8Array): Promise<void>;
  getFeature(reportId: number, length: number): Promise<Uint8Array>;
  write(reportId: number, data: Uint8Array): Promise<void>;
  onInput(cb: (data: Uint8Array) => void): () => void;
  close(): Promise<void>;
}

export interface HidBackend {
  readonly name: string;
  /** All HID collections the backend can currently see (WebHID: only those the user granted). */
  list(): Promise<HidInfo[]>;
  open(info: HidInfo): Promise<HidConnection>;
}

export type Logger = (dir: '→' | '←' | '⇢' | '⇠' | '!' | 'i', text: string) => void;

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export const hex = (b: ArrayLike<number>, max = 64): string =>
  Array.from(b).slice(0, max).map((x) => x.toString(16).padStart(2, '0')).join(' ') + (b.length > max ? ' …' : '');
