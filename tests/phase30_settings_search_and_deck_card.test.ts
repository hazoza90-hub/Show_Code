import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_SETTINGS } from '../src/shared/constants/defaults.ts';
import { searchSettingsIndex, SETTINGS_SEARCH_INDEX } from '../src/renderer/src/lib/settingsSearch.ts';

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf-8');

describe('Phase 30: Settings Search, Grouped Cards, Collapsed Deck & Real Agent Card', () => {
  it('defaults terminalGrid.activePaneFocus to bring-to-top', () => {
    assert.equal(DEFAULT_SETTINGS.terminalGrid.activePaneFocus, 'bring-to-top');
  });

  it('indexes all 8 settings tabs (including dedicated hacker tab) and searches accurately in EN and AR', () => {
    const tabs = new Set(SETTINGS_SEARCH_INDEX.map((e) => e.tab));
    assert.deepEqual(
      [...tabs].sort(),
      ['agents', 'appearance', 'codeGuard', 'general', 'hacker', 'sessions', 'studio', 'typing']
    );

    const robotAr = searchSettingsIndex('روبوت');
    assert.ok(robotAr.some((r) => r.sectionId === 'sessions-presence'));

    const hackerEn = searchSettingsIndex('hacker');
    assert.ok(hackerEn.some((r) => r.sectionId === 'appearance-hacker'));

    const gridAr = searchSettingsIndex('رفع اعلى');
    assert.ok(gridAr.some((r) => r.sectionId === 'typing-grid'));

    assert.deepEqual(searchSettingsIndex('   '), []);
  });

  it('keeps HackerOpsDeck collapsed by default with toggle embedded inside Transfer HUD (no header row)', () => {
    const storeSrc = read('src/renderer/src/store/useAppStore.ts');
    assert.match(storeSrc, /hackerDeckOpen:\s*false/);
    assert.match(storeSrc, /toggleHackerDeckOpen/);

    const deckSrc = read('src/renderer/src/components/layout/HackerOperationsDeck.tsx');
    assert.match(deckSrc, /preset\.showOpsDeck && \(\s*<button/);
    assert.doesNotMatch(deckSrc, /const \[collapsed, setCollapsed\]/);
    assert.match(deckSrc, /!hackerDeckOpen\) \{\s*return null;/);
  });

  it('renders Agent card with single-click collapsed details and NO fake metrics or Pause button', () => {
    const activitySrc = read('src/renderer/src/components/panels/ActivitySidebar.tsx');
    assert.match(activitySrc, /const \[detailsExpanded, setDetailsExpanded\] = useState\(false\);/);
    assert.match(activitySrc, /toggleReasoningFlow/);
    assert.match(activitySrc, /agentCardStepsLabel/);
    assert.match(activitySrc, /agentCardReasoningLabel/);
    assert.doesNotMatch(activitySrc, /tok\/s/);
    assert.doesNotMatch(activitySrc, /Edit Plan/);
    assert.doesNotMatch(activitySrc, /Pause/);
  });

  it('wires SettingsModal search bar and grouped 2-column section cards', () => {
    const settingsSrc = read('src/renderer/src/components/settings/SettingsModal.tsx');
    assert.match(settingsSrc, /searchSettingsIndex/);
    assert.match(settingsSrc, /settingsSearchPlaceholder/);
    assert.match(settingsSrc, /data-settings-section=/);
    assert.match(settingsSrc, /sectionId="sessions-presence"/);
    assert.match(settingsSrc, /sectionId="typing-speed"/);
    assert.match(settingsSrc, /sectionId="typing-style"/);
    assert.match(settingsSrc, /sectionId="typing-parallel"/);
    assert.match(settingsSrc, /sectionId="typing-grid"/);
  });
});
