#!/bin/sh
# SPDX-FileCopyrightText: 2026 tshihad
# SPDX-License-Identifier: MIT
# .deb post-install: install the udev rules so the keyboard is usable without root.
set -e
RULES="/opt/AULA Studio/resources/70-aula.rules"
if [ -f "$RULES" ]; then
  cp "$RULES" /etc/udev/rules.d/70-aula.rules
  udevadm control --reload-rules || true
  udevadm trigger --subsystem-match=hidraw || true
fi
