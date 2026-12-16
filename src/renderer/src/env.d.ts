/// <reference types="vite/client" />
import type { ShowCodeAPI } from '../../shared/types/ipc';

declare global {
  interface Window {
    showcode: ShowCodeAPI;
  }
}

export {};
