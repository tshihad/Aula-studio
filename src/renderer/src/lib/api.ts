// SPDX-FileCopyrightText: 2026 tshihad
// SPDX-License-Identifier: MIT
import type { DeviceApi } from '../../../core/api';
import { createWebApi } from './webApi';
import { webHidSupported } from '../../../core/transport/webHid';

/** Desktop: the preload bridge. Browser: WebHID, running the drivers in this page. */
export const api: DeviceApi = window.aula ?? createWebApi();
export const isWeb = api.platform === 'web';
export const webHidAvailable = !isWeb || webHidSupported();
