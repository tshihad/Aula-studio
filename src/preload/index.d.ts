import type { DeviceApi } from '../core/api';

declare global {
  interface Window {
    /** Present in the desktop app; absent in the browser build. */
    aula?: DeviceApi;
  }
}
export {};
