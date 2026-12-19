import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_SETTINGS } from '../src/shared/constants/defaults.ts';
import {
  clampPresenceCoords,
  computeFlightVector,
  formatPresenceModelShort,
  getAgentAccentColor,
  resolveAgentPresenceBadgeLabel,
  resolveMiniBotTool,
} from '../src/renderer/src/lib/agentPresence.ts';

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf-8');

describe('Phase 28: Mother Robot & Mini Bots Presence (Visual Phase 3)', () => {
  it('defaults agentPresence to OFF with robot-swarm style and normalizes legacy figma-badge in settingsStore', () => {
    assert.deepEqual(DEFAULT_SETTINGS.agentPresence, {
      enabled: false,
      style: 'robot-swarm',
    });

    const settingsStoreSrc = read('src/main/store/settingsStore.ts');
    assert.match(settingsStoreSrc, /agentPresence:\s*\(\(\)\s*=>/);
    assert.match(settingsStoreSrc, /enabled:\s*Boolean\(merged\.enabled\)/);
    assert.match(
      settingsStoreSrc,
      /merged\.style === 'agent-companion' \? 'agent-companion' : 'robot-swarm'/
    );
  });

  it('returns consistent brand accent colors, mini-bot tools, flight arcs, and short model labels', () => {
    assert.equal(getAgentAccentColor('antigravity'), '#6366F1');
    assert.equal(getAgentAccentColor('claude-code'), '#D97757');
    assert.equal(getAgentAccentColor('codex'), '#10A37F');
    assert.equal(getAgentAccentColor('opencode'), '#38BDF8');
    assert.equal(getAgentAccentColor('hermes'), '#F59E0B');
    assert.equal(getAgentAccentColor('zadloop'), '#8B5CF6');
    assert.equal(getAgentAccentColor('zcode'), '#EC4899');
    assert.equal(getAgentAccentColor('vscode'), '#007ACC');
    assert.equal(getAgentAccentColor('universal-fs'), '#22D3EE');

    assert.equal(resolveMiniBotTool('reading'), 'lens');
    assert.equal(resolveMiniBotTool('typing'), 'wrench');
    assert.equal(resolveMiniBotTool('editing-live'), 'wrench');
    assert.equal(resolveMiniBotTool('terminal'), 'terminal');

    const vec = computeFlightVector(100, 120, 500, 200);
    assert.equal(vec.startX, 100);
    assert.equal(vec.endX, 500);
    assert.ok(vec.midY < Math.min(vec.startY, vec.endY), 'flight should arc upward smoothly');

    assert.equal(formatPresenceModelShort(null), null);
    assert.equal(formatPresenceModelShort('   '), null);
    assert.equal(formatPresenceModelShort('  Gemini  4  '), 'Gemini 4');
    const longModel = formatPresenceModelShort('claude-sonnet-4-5-20250929-thinking-ultra');
    assert.ok(longModel && longModel.length <= 24 && longModel.endsWith('…'));

    const badge = resolveAgentPresenceBadgeLabel('antigravity', 'Gemini 4 Hydrogen');
    assert.equal(badge.primary, 'Antigravity');
    assert.equal(badge.secondary, 'Gemini 4 Hydrogen');
  });

  it('clamps presence coordinates within container bounds and flips above near bottom edge', () => {
    const normal = clampPresenceCoords(120, 80, 800, 500, 190, 36);
    assert.deepEqual(normal, { x: 120, y: 100, flipAbove: false });

    const leftClamp = clampPresenceCoords(-30, 50, 800, 500, 190, 36);
    assert.equal(leftClamp.x, 8);
    assert.equal(leftClamp.flipAbove, false);

    const rightClamp = clampPresenceCoords(790, 50, 800, 500, 190, 36);
    assert.equal(rightClamp.x, 602);

    const bottomFlip = clampPresenceCoords(100, 465, 800, 500, 190, 36);
    assert.equal(bottomFlip.flipAbove, true);
    assert.equal(bottomFlip.y, 423);
  });

  it('removes figma-badge and wires Mother Robot, mini-bot swarm, and tool badges cleanly', () => {
    const typingSrc = read('src/renderer/src/lib/typingEngine.ts');
    assert.match(typingSrc, /export interface TypingPresencePoint/);
    assert.match(typingSrc, /setPresenceListener\(/);

    const overlaySrc = read('src/renderer/src/components/editor/AgentPresenceOverlay.tsx');
    assert.match(overlaySrc, /robot-swarm/);
    assert.match(overlaySrc, /showcode-companion-float/);
    assert.match(overlaySrc, /AgentRobotAvatar/);
    assert.doesNotMatch(overlaySrc, /figma-badge/);

    const swarmSrc = read('src/renderer/src/components/editor/RobotSwarmLayer.tsx');
    assert.match(swarmSrc, /data-mother-robot-anchor/);
    assert.match(swarmSrc, /data-terminal-pane/);
    assert.match(swarmSrc, /computeFlightVector/);

    const activitySrc = read('src/renderer/src/components/panels/ActivitySidebar.tsx');
    assert.match(activitySrc, /data-mother-robot-anchor/);
    assert.match(activitySrc, /size="mother"/);

    const appShellSrc = read('src/renderer/src/components/layout/AppShell.tsx');
    assert.match(appShellSrc, /<RobotSwarmLayer \/>/);

    const viewportSrc = read('src/renderer/src/components/editor/CodeViewport.tsx');
    assert.match(viewportSrc, /AgentPresenceOverlay/);
    assert.doesNotMatch(viewportSrc, /figma-badge/);

    const gridPaneSrc = read('src/renderer/src/components/editor/TerminalGridPane.tsx');
    const overlayMatches = gridPaneSrc.match(/<AgentPresenceOverlay/g) ?? [];
    assert.equal(overlayMatches.length, 2);
    assert.doesNotMatch(gridPaneSrc, /figma-badge/);

    const settingsSrc = read('src/renderer/src/components/settings/SettingsModal.tsx');
    assert.match(settingsSrc, /agentPresenceStyleRobotSwarm/);
    assert.match(settingsSrc, /agentPresenceStyleCompanion/);
    assert.doesNotMatch(settingsSrc, /figma-badge/);
  });
});
