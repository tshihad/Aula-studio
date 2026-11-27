// SPDX-FileCopyrightText: 2026 tshihad
// SPDX-License-Identifier: MIT
import type { RGB } from '../../../core/types';

export const toHex = ([r, g, b]: RGB): string => '#' + [r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('');
export const fromHex = (h: string): RGB => {
  const n = parseInt(h.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
