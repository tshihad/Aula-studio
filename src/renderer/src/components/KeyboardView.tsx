// SPDX-FileCopyrightText: 2026 tshihad
// SPDX-License-Identifier: MIT
import type { KeyDef, RGB } from '../../../core/types';
import { toHex } from '../lib/color';
import { hidName } from '../../../core/keycodes';

const PRETTY: Record<string, string> = {
  Shift_L: 'Shift', Shift_R: 'Shift', Ctrl_L: 'Ctrl', Ctrl_R: 'Ctrl', Alt_L: 'Alt', Alt_R: 'Alt',
  Win_L: 'Win', CapsLock: 'Caps', Backspace: '⌫', del: 'Del', home: 'Home', end: 'End', Fn: 'Fn',
  '↑': '↑', '↓': '↓', '←': '←', '→': '→',
};
const label = (k: KeyDef): string => PRETTY[k.name] ?? hidName(k.code);

interface Props {
  keys: KeyDef[];
  colors?: Record<number, RGB>;
  selected?: Set<number>;
  marked?: Set<number>;
  onKey?: (k: KeyDef, e: React.MouseEvent) => void;
  onKeyEnter?: (k: KeyDef, e: React.MouseEvent) => void;
  sub?: (k: KeyDef) => string | undefined;
}

/** Draws the layout from the model's key rectangles (800x300 space), no photo needed. */
export function KeyboardView({ keys, colors, selected, marked, onKey, onKeyEnter, sub }: Props) {
  const minX = Math.min(...keys.map((k) => k.x)) - 14;
  const minY = Math.min(...keys.map((k) => k.y)) - 14;
  const maxX = Math.max(...keys.map((k) => k.x + k.w)) + 14;
  const maxY = Math.max(...keys.map((k) => k.y + k.h)) + 14;
  return (
    <svg className="kbd" viewBox={`${minX} ${minY} ${maxX - minX} ${maxY - minY}`} role="group" aria-label="Keyboard layout">
      <rect x={minX} y={minY} width={maxX - minX} height={maxY - minY} rx={14} className="kbd-case" />
      {keys.map((k) => {
        const c = colors?.[k.code];
        const isSel = selected?.has(k.code);
        const s = sub?.(k);
        return (
          <g
            key={k.code}
            className={`key${isSel ? ' sel' : ''}${marked?.has(k.code) ? ' marked' : ''}${onKey ? ' clickable' : ''}`}
            onMouseDown={(e) => onKey?.(k, e)}
            onMouseEnter={(e) => onKeyEnter?.(k, e)}
          >
            <title>{k.name}</title>
            <rect x={k.x + 1} y={k.y + 1} width={k.w - 2} height={k.h - 2} rx={4} className="key-cap" />
            {c && <rect x={k.x + 3} y={k.y + k.h - 7} width={k.w - 6} height={4} rx={2} fill={toHex(c)} className="key-led" />}
            <text x={k.x + k.w / 2} y={k.y + (s ? 13 : k.h / 2 + 1)} className="key-label">{label(k)}</text>
            {s && <text x={k.x + k.w / 2} y={k.y + 23} className="key-sub">{s}</text>}
          </g>
        );
      })}
    </svg>
  );
}
