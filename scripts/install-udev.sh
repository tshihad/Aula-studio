#!/bin/sh
# SPDX-FileCopyrightText: 2026 tshihad
# SPDX-License-Identifier: MIT
# Linux: installs the udev rules so AULA Studio (desktop, CLI, or Chrome/WebHID) can access the keyboard.
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
sudo cp "$HERE/../resources/linux/70-aula.rules" /etc/udev/rules.d/70-aula.rules
sudo udevadm control --reload-rules
sudo udevadm trigger --subsystem-match=hidraw
echo "udev rules installed. Unplug and replug the keyboard / dongle if it still is not accessible."
