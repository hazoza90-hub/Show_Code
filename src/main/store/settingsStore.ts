import { app } from 'electron';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DEFAULT_SETTINGS } from '../../shared/constants/defaults';
import type { AppSettings } from '../../shared/types/settings';

function mergeSettings(base: AppSettings, patch: Partial<AppSettings>): AppSettings {
  return {
    ...base,
    ...patch,
    hackerMode: {
      ...base.hackerMode,
      ...(patch.hackerMode ?? {}),
    },
    panels: {
      ...base.panels,
      ...(patch.panels ?? {}),
    },
    studio: {
      ...base.studio,
      ...(patch.studio ?? {}),
    },
    audio: {
      ...base.audio,
      ...(patch.audio ?? {}),
    },
    terminalGrid: {
      ...base.terminalGrid,
      ...(patch.terminalGrid ?? {}),
    },
    agentDock: (() => {
      const merged = {
        ...base.agentDock,
        ...(patch.agentDock ?? {}),
      };
      if ((merged.activeMode as string) === 'antigravity-gui') {
        merged.activeMode = 'gui-split';
      }
      if (![30, 35, 40, 50].includes(merged.splitRatio)) {
        merged.splitRatio = 35;
      }
      return merged;
    })(),
  };
}

export class SettingsStore {
  private settings: AppSettings = structuredClone(DEFAULT_SETTINGS);
  private filePath: string | null = null;

  private getFilePath(): string {
    if (!this.filePath) {
      this.filePath = join(app.getPath('userData'), 'showcode-settings.json');
    }
    return this.filePath;
  }

  load(): AppSettings {
    try {
      const target = this.getFilePath();
      if (existsSync(target)) {
        const raw = readFileSync(target, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<AppSettings>;
        this.settings = mergeSettings(DEFAULT_SETTINGS, parsed);
      } else {
        this.settings = structuredClone(DEFAULT_SETTINGS);
      }
    } catch {
      this.settings = structuredClone(DEFAULT_SETTINGS);
    }
    return this.settings;
  }

  get(): AppSettings {
    return this.settings;
  }

  update(patch: Partial<AppSettings>): AppSettings {
    this.settings = mergeSettings(this.settings, patch);
    try {
      const target = this.getFilePath();
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, JSON.stringify(this.settings, null, 2), 'utf-8');
    } catch {
      // Ignore disk write failure in restricted contexts; in-memory state remains active.
    }
    return this.settings;
  }
}

export const settingsStore = new SettingsStore();
