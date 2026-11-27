# Notice

AULA Studio is a cross-platform derivative of **AulaToolkit** by Livvaa
(<https://github.com/livvaa/AulaToolkit>), licensed under the GNU General Public License v3.0 or later.

Files ported from AulaToolkit carry a `GPL-3.0-or-later` SPDX header. They are:

- `src/core/protocol/aula04.ts` — the reverse-engineered AULA "04" protocol encoders
- `src/core/drivers/aula04.ts` — the S75 Pro transport and command sequencing
- `src/core/models/s75pro*.ts` — model definition and key layout
- `src/core/models/index.ts`, `src/core/types.ts`, `src/core/keycodes.ts`
- `src/core/transport/port.ts`, `src/core/transport/nodeHid.ts`
- `tests/aula04.test.ts`

All other AULA Studio code is MIT-licensed (`Copyright (c) 2026 tshihad`).
Distributed builds combine both, so they are covered by GPL-3.0-or-later. See `LICENSE`.

This is an unofficial project, not affiliated with AULA. Product names belong to their owners.
