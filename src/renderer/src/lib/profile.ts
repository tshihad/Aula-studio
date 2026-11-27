// SPDX-FileCopyrightText: 2026 tshihad
// SPDX-License-Identifier: MIT
// The keyboard cannot report its configuration back, so the app remembers what it last wrote.
import { useCallback, useEffect, useState } from 'react';
import type { DeviceModel, KeyboardProfile } from '../../../core/types';
import { DEFAULT_LIGHTING } from '../../../core/drivers/aula04';

export const defaultProfile = (m: DeviceModel): KeyboardProfile => ({
  lighting: { ...DEFAULT_LIGHTING },
  perKey: {},
  keymap: {},
  fnKeymap: {},
  settings: Object.fromEntries((m.settings ?? []).map((s) => [s.key, s.default])),
  barMode: m.barModes?.[0]?.mode,
});

const storageKey = (m: DeviceModel): string => `aula-studio:profile:${m.id}`;

export function useProfile(m: DeviceModel): [KeyboardProfile, (p: Partial<KeyboardProfile>) => void, (p: KeyboardProfile) => void] {
  const [profile, setProfile] = useState<KeyboardProfile>(() => {
    try {
      const raw = localStorage.getItem(storageKey(m));
      if (raw) return { ...defaultProfile(m), ...JSON.parse(raw) };
    } catch { /* fall through */ }
    return defaultProfile(m);
  });
  useEffect(() => { localStorage.setItem(storageKey(m), JSON.stringify(profile)); }, [m, profile]);
  const patch = useCallback((p: Partial<KeyboardProfile>) => setProfile((cur) => ({ ...cur, ...p })), []);
  return [profile, patch, setProfile];
}
