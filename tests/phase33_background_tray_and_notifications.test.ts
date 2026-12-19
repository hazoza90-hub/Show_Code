import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ShowCodeEvent } from '../src/shared/types/events.ts';
import { DEFAULT_SETTINGS } from '../src/shared/constants/defaults.ts';
import {
  BackgroundNotificationGate,
  getTrayLabels,
  shouldHideToTray,
} from '../src/main/agents/backgroundMonitor.ts';

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf-8');

function mkRead(ws: string, agent: ShowCodeEvent['agent'] = 'antigravity', hydrated = false): ShowCodeEvent {
  return {
    id: `e_${Math.random()}`,
    timestamp: Date.now(),
    type: 'file:read',
    agent,
    workspacePath: ws,
    filePath: `${ws}/src/index.ts`,
    hydrated,
  };
}

function mkTurn(ws: string, agent: ShowCodeEvent['agent'] = 'antigravity'): ShowCodeEvent {
  return {
    id: `t_${Math.random()}`,
    timestamp: Date.now(),
    type: 'turn:start',
    agent,
    workspacePath: ws,
    promptSummary: 'Next request',
  };
}

describe('Phase 33: Background Monitoring, System Tray & Windows Notifications', () => {
  it('defaults backgroundMonitoring to OFF for tray/startup and ON for notifications while unfocused', () => {
    assert.deepEqual(DEFAULT_SETTINGS.backgroundMonitoring, {
      enabled: false,
      launchAtStartup: false,
      notificationsEnabled: true,
    });
    assert.equal(shouldHideToTray(DEFAULT_SETTINGS, false), false);
    assert.equal(
      shouldHideToTray({ backgroundMonitoring: { enabled: true, launchAtStartup: false, notificationsEnabled: true } }, false),
      true
    );
    assert.equal(
      shouldHideToTray({ backgroundMonitoring: { enabled: true, launchAtStartup: false, notificationsEnabled: true } }, true),
      false
    );

    const ar = getTrayLabels('ar', false);
    assert.equal(ar.open, 'فتح ShowCode');
    assert.equal(getTrayLabels('ar', true).togglePause, 'استئناف المراقبة');
    assert.equal(getTrayLabels('en', false).quit, 'Quit ShowCode');
  });

  it('notifies on any live event including reads, suppresses ignored repeats, and re-notifies only on new turn or agent/project', () => {
    const gate = new BackgroundNotificationGate();

    // Never fires while window is focused or event is hydrated
    assert.equal(
      gate.evaluate(mkRead('/proj/alpha'), { enabled: true, isWindowFocused: true, language: 'ar' }),
      null
    );
    assert.equal(
      gate.evaluate(mkRead('/proj/alpha', 'antigravity', true), { enabled: true, isWindowFocused: false, language: 'ar' }),
      null
    );

    // Fires on file:read when hidden / minimized / unfocused
    const first = gate.evaluate(mkRead('/proj/alpha'), {
      enabled: true,
      isWindowFocused: false,
      language: 'ar',
    });
    assert.ok(first?.notify);
    assert.equal(first?.body, 'انتقل إلى المشروع الآن');

    // Repeat event in same project + same turn is SUPPRESSED (no 5-minute nag timer)
    assert.equal(
      gate.evaluate(mkRead('/proj/alpha'), { enabled: true, isWindowFocused: false, language: 'ar' }),
      null
    );

    // Different project fires immediately
    const beta = gate.evaluate(mkRead('/proj/beta'), {
      enabled: true,
      isWindowFocused: false,
      language: 'en',
    });
    assert.ok(beta?.notify);
    assert.equal(beta?.body, 'Jump to Project Now');

    // New turn:start without workspacePath resolves to antigravity's latest workspace ('beta') and re-notifies!
    const bareTurnBeta: ShowCodeEvent = {
      id: 'bare_turn_beta',
      timestamp: Date.now(),
      type: 'turn:start',
      agent: 'antigravity',
      promptSummary: 'Second prompt on beta without workspacePath',
    };
    const nextTurnBeta = gate.evaluate(bareTurnBeta, {
      enabled: true,
      isWindowFocused: false,
      language: 'en',
    });
    assert.ok(nextTurnBeta?.notify);
    assert.equal(nextTurnBeta?.workspaceName, 'beta');

    // New turn:start on alpha re-notifies immediately!
    const nextTurn = gate.evaluate(mkTurn('/proj/alpha'), {
      enabled: true,
      isWindowFocused: false,
      language: 'ar',
    });
    assert.ok(nextTurn?.notify);
    assert.equal(nextTurn?.workspaceName, 'alpha');

    // Different agent on alpha re-notifies immediately!
    const otherAgent = gate.evaluate(mkRead('/proj/alpha', 'codex'), {
      enabled: true,
      isWindowFocused: false,
      language: 'ar',
    });
    assert.ok(otherAgent?.notify);

    // Paused suppresses everything
    gate.setPaused(true);
    assert.equal(
      gate.evaluate(mkTurn('/proj/gamma'), { enabled: true, isWindowFocused: false, language: 'ar' }),
      null
    );
  });

  it('wires Tray, Notification, SingleInstanceLock, auto-start, preload, App.tsx fast open, and single Settings card', () => {
    const mainSrc = read('src/main/index.ts');
    assert.match(mainSrc, /requestSingleInstanceLock/);
    assert.match(mainSrc, /setAppUserModelId\('com\.showcode\.app'\)/);
    assert.match(mainSrc, /new Tray\(/);
    assert.match(mainSrc, /new Notification\(/);
    assert.match(mainSrc, /setLoginItemSettings/);
    assert.match(mainSrc, /--background/);
    assert.match(mainSrc, /IPC_CHANNELS\.BACKGROUND_OPEN_PROJECT/);

    const preloadSrc = read('src/preload/index.ts');
    assert.match(preloadSrc, /onBackgroundOpenProject/);
    assert.match(preloadSrc, /testBackgroundNotification/);

    const appSrc = read('src/renderer/src/App.tsx');
    assert.match(appSrc, /openProjectFromBackground/);

    const storeSrc = read('src/renderer/src/store/useAppStore.ts');
    assert.match(storeSrc, /openProjectFromBackground:/);
    assert.match(storeSrc, /'single-turn'/);
    assert.match(storeSrc, /getSessionTurnEvents/);

    const settingsSrc = read('src/renderer/src/components/settings/SettingsModal.tsx');
    const cardMatches = settingsSrc.match(/sectionId="general-background"/g) ?? [];
    assert.equal(cardMatches.length, 1, 'Expected exactly one general-background Settings card');
    const testBtnMatches = settingsSrc.match(/settingBackgroundTestBtn/g) ?? [];
    assert.equal(testBtnMatches.length, 1, 'Expected exactly one notification test button');
  });
});
