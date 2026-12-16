import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { UnifiedEventBus } from '../src/main/bus/eventBus.ts';
import { translations } from '../src/renderer/src/i18n/translations.ts';
import { THEMES, THEME_LIST } from '../src/renderer/src/styles/themes.ts';
import type { ThemeId } from '../src/shared/types/settings.ts';

describe('Phase 1: UnifiedEventBus', () => {
  it('emits events with unique IDs and timestamps, notifies listeners, and bounds history', () => {
    const bus = new UnifiedEventBus();
    const received: string[] = [];
    const forwarded: string[] = [];

    bus.on('event', (evt) => received.push(evt.id));
    bus.setForwarder((evt) => forwarded.push(evt.id));

    for (let i = 0; i < 210; i++) {
      bus.emitEvent({
        type: 'agent:status',
        agent: 'antigravity',
        status: 'thinking',
        message: `step ${i}`,
      });
    }

    assert.equal(received.length, 210);
    assert.equal(forwarded.length, 210);
    assert.equal(new Set(received).size, 210);
    assert.equal(bus.getHistory().length, 200);
    assert.ok(bus.getHistory()[0].timestamp > 0);
  });
});

describe('Phase 1: Bilingual i18n parity', () => {
  it('has identical non-empty translation keys in EN and AR', () => {
    const enKeys = Object.keys(translations.en).sort();
    const arKeys = Object.keys(translations.ar).sort();

    assert.deepEqual(enKeys, arKeys);

    for (const key of enKeys) {
      const k = key as keyof typeof translations.en;
      assert.ok(translations.en[k].trim().length > 0, `Empty EN key: ${key}`);
      assert.ok(translations.ar[k].trim().length > 0, `Empty AR key: ${key}`);
    }
  });
});

describe('Phase 1: Theme registry integrity', () => {
  it('defines all 10 expected themes with valid CSS vars and Monaco rules', () => {
    const expectedIds: ThemeId[] = [
      'obsidian-dark',
      'hacker-green',
      'hacker-amber',
      'tokyo-night',
      'catppuccin-mocha',
      'dracula',
      'github-dark',
      'monokai-pro',
      'synthwave-84',
      'clean-light',
    ];

    assert.equal(THEME_LIST.length, 10);
    for (const id of expectedIds) {
      const theme = THEMES[id];
      assert.ok(theme, `Missing theme: ${id}`);
      assert.ok(theme.cssVars['--bg-app']);
      assert.ok(theme.cssVars['--accent']);
      assert.ok(theme.monacoTheme.rules.length > 0);
      assert.ok(theme.monacoTheme.colors['editor.background']);
    }

    assert.equal(THEMES['hacker-green'].isHacker, true);
    assert.equal(THEMES['hacker-amber'].isHacker, true);
    assert.equal(THEMES['obsidian-dark'].isHacker, false);
    assert.equal(THEMES['clean-light'].isLight, true);
  });
});
