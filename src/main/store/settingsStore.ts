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
      if (
        (merged.activeMode as string) === 'antigravity-gui' ||
        (merged.activeMode as string) === 'zcode'
      ) {
        merged.activeMode = 'gui-split';
      }
      if (![30, 35, 40, 50].includes(merged.splitRatio)) {
        merged.splitRatio = 35;
      }
      return merged;
    })(),
    vscodeBridge: (() => {
      const merged = {
        ...base.vscodeBridge,
        ...(patch.vscodeBridge ?? {}),
      };
      if (typeof merged.spotlightDimming !== 'boolean') {
        merged.spotlightDimming = true;
      }
      if (merged.spotlightScope !== 'function' && merged.spotlightScope !== 'line') {
        merged.spotlightScope = 'function';
      }
      return merged;
    })(),
    localSessions: (() => {
      const merged = {
        ...base.localSessions,
        ...(patch.localSessions ?? {}),
      };
      const mins = Number(merged.idleMinutes);
      merged.idleMinutes = Number.isFinite(mins)
        ? Math.max(1, Math.min(1440, Math.round(mins)))
        : 30;
      return merged;
    })(),
    sessionIsolationMode:
      patch.sessionIsolationMode === 'by-project-and-agent' ||
      base.sessionIsolationMode === 'by-project-and-agent'
        ? (patch.sessionIsolationMode ?? base.sessionIsolationMode)
        : 'by-project',
    codeGuard: (() => {
      const merged = {
        ...base.codeGuard,
        ...(patch.codeGuard ?? {}),
      };
      const clampNum = (v: unknown, def: number, min: number, max: number) => {
        const n = Number(v);
        return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : def;
      };
      merged.enabled = Boolean(merged.enabled);
      merged.liveScanEnabled = Boolean(merged.liveScanEnabled);
      merged.excludeMetaAndGenerated =
        typeof merged.excludeMetaAndGenerated === 'boolean'
          ? merged.excludeMetaAndGenerated
          : true;
      merged.liveAlertMode =
        merged.liveAlertMode === 'toast-all' ? 'toast-all' : 'quiet-security-only';
      merged.promptLanguage = merged.promptLanguage === 'ar' ? 'ar' : 'en';
      merged.maxFileLinesWarn = clampNum(merged.maxFileLinesWarn, 400, 100, 5000);
      merged.maxFileLinesError = clampNum(
        merged.maxFileLinesError,
        700,
        merged.maxFileLinesWarn + 50,
        10000
      );
      merged.maxFunctionLines = clampNum(merged.maxFunctionLines, 70, 15, 500);
      merged.maxNestingDepth = clampNum(merged.maxNestingDepth, 5, 2, 15);
      merged.maxParameters = clampNum(merged.maxParameters, 6, 2, 20);
      merged.maxFanOut = clampNum(merged.maxFanOut, 15, 3, 100);
      merged.disabledRules = Array.isArray(merged.disabledRules)
        ? merged.disabledRules
        : [];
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
