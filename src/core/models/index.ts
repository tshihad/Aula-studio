// SPDX-FileCopyrightText: Livvaa and AulaToolkit contributors
// SPDX-FileCopyrightText: 2026 tshihad (modifications)
// SPDX-License-Identifier: GPL-3.0-or-later
import type { DeviceModel } from '../types';
import { S75PRO } from './s75pro';

/** Supported models. Add more AULA "04"-protocol keyboards here. */
export const MODELS: DeviceModel[] = [S75PRO];

export const modelById = (id: string): DeviceModel | undefined => MODELS.find((m) => m.id === id);

export const modelForIds = (vendorId: number, productId: number): DeviceModel | undefined =>
  MODELS.find((m) => m.usb.some((u) => u.vendorId === vendorId && u.productId === productId));

/** Every vendor/product id pair we know about (used for WebHID filters and udev rules). */
export const ALL_USB_IDS = MODELS.flatMap((m) => m.usb.map((u) => ({ vendorId: u.vendorId, productId: u.productId })));
