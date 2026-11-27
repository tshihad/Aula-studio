// SPDX-FileCopyrightText: Livvaa and AulaToolkit contributors
// SPDX-FileCopyrightText: 2026 tshihad (modifications)
// SPDX-License-Identifier: GPL-3.0-or-later
// Shared types for the device core, the desktop shell and the UI.
// Trimmed from AulaToolkit (https://github.com/livvaa/AulaToolkit), GPL-3.0-or-later.

export type Link = 'usb' | '2.4g' | 'bluetooth' | 'none';
export type ProtocolId = 'aula04';

export interface UsbId {
  vendorId: number;
  productId: number;
  role: 'usb' | 'dongle';
  /** USB interface number that carries the vendor protocol, when known. */
  iface?: number;
}

export interface KeyDef {
  /** HID usage code of the physical key. */
  code: number;
  name: string;
  /** Slot in the 4-byte-per-key keymap block. */
  idx: number;
  /** Slot in the per-key RGB block. */
  light: number;
  /** Position in an 800x300 layout space. */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LightMode {
  mode: number;
  name: string;
  /** Capability bits: 1 brightness, 2 speed, 4 direction L/R, 8 direction U/D, 16 colourful toggle, 32 colour. */
  caps: number;
}

export const CAP = { BRIGHTNESS: 1, SPEED: 2, DIR_LR: 4, DIR_UD: 8, COLORFUL: 16, COLOR: 32 } as const;

export interface SettingDef {
  key: string;
  label: string;
  type: 'check' | 'select';
  default: number;
  options?: [number, string][];
}

export interface DeviceModel {
  id: string;
  name: string;
  brand: string;
  kind: 'keyboard';
  protocol: ProtocolId;
  usb: UsbId[];
  tagline: string;
  verified?: boolean;
  specs: { label: string; value: string }[];
  features: {
    lighting?: boolean;
    perkey?: boolean;
    keymap?: boolean;
    fnLayer?: boolean;
    macros?: boolean;
    screen?: boolean;
    settings?: boolean;
    bar?: boolean;
    battery?: boolean;
    clock?: boolean;
    [k: string]: boolean | undefined;
  };
  layout: KeyDef[];
  lightModes: LightMode[];
  barModes?: { mode: number; name: string }[];
  lightRange: { brightness: number; speed: number };
  settings?: SettingDef[];
  /** Byte of each checkbox in the settings payload when it differs from the S75 Pro's. */
  settingsBytes?: { winLock: number; altF4: number; altTab: number };
  screen?: { width: number; height: number; headLength: number; maxFrames: number; chunk: number };
  // Upstream metadata we keep for reference but do not use.
  image?: string;
  gallery?: string[];
  topImage?: { id: string; width: number; height: number };
  bluetoothName?: string;
  productMatch?: string;
}

export type KeyAction =
  | { type: 'default' }
  | { type: 'disable' }
  | { type: 'key'; code: number; mods: number }
  | { type: 'mouse'; id: number }
  | { type: 'media'; usage: number }
  | { type: 'macro'; index: number; mode: number; loops?: number };

export type MacroStepKind = 'KEY_DOWN' | 'KEY_UP' | 'MOUSE_DOWN' | 'MOUSE_UP' | 'delay';

export interface MacroStep {
  kind: MacroStepKind;
  code?: number;
  ms?: number;
}

export interface Macro {
  id: string;
  name: string;
  steps: MacroStep[];
}

export type RGB = [number, number, number];

export interface LightingState {
  mode: number;
  color: RGB;
  colorful: boolean;
  brightness: number;
  speed: number;
  direction: number;
}

/** Everything the app remembers about one keyboard (the device cannot be read back). */
export interface KeyboardProfile {
  lighting: LightingState;
  perKey: Record<number, RGB>;
  keymap: Record<number, KeyAction>;
  fnKeymap: Record<number, KeyAction>;
  settings: Record<string, number>;
  barMode?: number;
}

export interface DeviceStatus {
  /** Unique key for this attached device (model id + link). */
  key: string;
  modelId: string;
  link: Link;
  productName: string;
  battery: number | null;
  batteryAt?: number | null;
  charging: boolean;
}

export type LogDir = '→' | '←' | '⇢' | '⇠' | '!' | 'i';

export interface LogEntry {
  t: number;
  dir: LogDir;
  text: string;
}

export interface ScreenFrame {
  /** RGB565 little-endian pixels, width*height*2 bytes. */
  pixels: Uint8Array;
  delayMs: number;
}
