// SPDX-FileCopyrightText: 2026 tshihad
// SPDX-License-Identifier: MIT
// Bundles the CLI into a single CommonJS file; node-hid stays external (native module).
import { build } from 'esbuild';
await build({
  entryPoints: ['src/cli/index.ts'],
  outfile: 'out/cli/aula.cjs',
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  external: ['node-hid'],
  banner: { js: '#!/usr/bin/env node' },
});
console.log('built out/cli/aula.cjs');
