import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_SETTINGS } from '../src/shared/constants/defaults.ts';
import { ensureDemoWorkspaces } from '../src/main/bus/demoWorkspace.ts';
import { analyzeWorkspaceProject } from '../src/main/agents/projectAnalyzer.ts';
import { auditWorkspaceCodeGuard } from '../src/main/agents/codeGuardAnalyzer.ts';
import { inspectFileXray } from '../src/main/agents/codeXrayAnalyzer.ts';

function read(relPath: string): string {
  return readFileSync(join(process.cwd(), relPath), 'utf-8');
}

describe('Phase 34: Full-feature Demo & Shared Reasoning Pill Icons', () => {
  it('materializes a real multi-language demo workspace and companion workspace powering Project Graph, Code Guard, and Code X-Ray', () => {
    const demo = ensureDemoWorkspaces();
    assert.ok(existsSync(demo.workspacePath));
    assert.ok(existsSync(demo.companionPath));
    assert.ok(existsSync(demo.companionFiles.protocolPath));
    assert.ok(existsSync(demo.companionFiles.metricsSchemaPath));
    assert.ok(Object.keys(demo.files).length >= 22);

    const analysis = analyzeWorkspaceProject(demo.workspacePath);
    assert.ok(analysis, 'Project analysis should succeed on demo workspace');
    assert.ok(analysis.totalFiles >= 20);
    assert.ok(analysis.edges.length >= 10, `Expected rich import graph edges, got ${analysis.edges.length}`);
    const langs = new Set(analysis.languages.map((l) => l.language));
    assert.ok(langs.has('typescript'));
    assert.ok(langs.has('json'));
    assert.ok(langs.has('css'));
    assert.ok(langs.has('python'));

    const report = auditWorkspaceCodeGuard(demo.workspacePath, DEFAULT_SETTINGS.codeGuard);
    assert.ok(report, 'Code Guard report should succeed on demo workspace');
    assert.ok(report.counts.error >= 1, 'Expected at least 1 real Code Guard error');
    assert.ok(report.counts.warning >= 1, 'Expected at least 1 real Code Guard warning');
    assert.ok(report.counts.byCategory.security >= 1, 'Expected security finding');
    assert.ok(report.counts.byCategory.reliability >= 1, 'Expected reliability finding');
    assert.ok(report.counts.byCategory.architecture >= 1, 'Expected architecture finding');
    assert.ok(report.counts.byCategory.hygiene >= 1, 'Expected hygiene finding');

    const dispatcherPath = join(demo.workspacePath, 'src', 'core', 'StreamDispatcher.ts');
    const dispatcherCode = readFileSync(dispatcherPath, 'utf-8');
    const xray = inspectFileXray(demo.workspacePath, dispatcherPath, dispatcherCode);
    assert.ok(xray, 'Code X-Ray should succeed on StreamDispatcher.ts');
    assert.ok(xray.symbols.some((s) => s.name === 'StreamDispatcher' || s.name === 'dispatch'));
    assert.ok(xray.fileImportedBy.length >= 1, 'Expected real cross-file importers for StreamDispatcher.ts');
  });

  it('covers all event types and all 7 agent statuses inside UnifiedEventBus.runDemoSequence', () => {
    const src = read('src/main/bus/eventBus.ts');
    const requiredEvents = [
      'workspace:detected',
      'turn:start',
      'agent:status',
      'agent:search',
      'file:open',
      'file:read',
      'file:cursor',
      'file:create',
      'file:edit:start',
      'file:edit:apply',
      'file:delete',
      'terminal:run',
      'terminal:output',
      'workspace:external-read',
      'workspace:activity-prompt',
    ];
    for (const evt of requiredEvents) {
      assert.match(src, new RegExp(`type:\\s*'${evt}'`), `Missing demo event: ${evt}`);
    }

    const requiredStatuses = [
      'thinking',
      'searching',
      'reading',
      'editing',
      'running',
      'fixing',
      'idle',
    ];
    for (const status of requiredStatuses) {
      assert.match(src, new RegExp(`status:\\s*'${status}'`), `Missing demo agent status: ${status}`);
    }
    assert.match(src, /demo_term_1/);
    assert.match(src, /demo_term_2/);
    assert.match(src, /exitCode:\s*1/);
    assert.match(src, /exitCode:\s*0/);
  });

  it('shares REASONING_STAGE_STYLE icons and colors across ReasoningFlowView and OrbitalHackerView pill', () => {
    const styleSrc = read('src/renderer/src/components/review/reasoningStageStyle.ts');
    assert.match(styleSrc, /REASONING_STAGE_STYLE/);
    assert.match(styleSrc, /MessageSquare/);
    assert.match(styleSrc, /Brain/);
    assert.match(styleSrc, /Eye/);
    assert.match(styleSrc, /FileCode2/);
    assert.match(styleSrc, /Terminal/);
    assert.match(styleSrc, /CheckCircle2/);

    const reasoningSrc = read('src/renderer/src/components/review/ReasoningFlowView.tsx');
    assert.match(reasoningSrc, /REASONING_STAGE_STYLE as STAGE_STYLE/);

    const orbitalSrc = read('src/renderer/src/components/layout/OrbitalHackerView.tsx');
    assert.match(orbitalSrc, /REASONING_STAGE_STYLE/);
    assert.match(orbitalSrc, /<CurrentStepIcon/);
    assert.match(orbitalSrc, /currentStepStyle\.bg/);
    assert.match(orbitalSrc, /currentStepStyle\.border/);
    assert.match(orbitalSrc, /currentStepStyle\.color/);
    assert.doesNotMatch(orbitalSrc, /h-1\.5 w-1\.5 shrink-0 rounded-full \$\{isWorkingNow/);
  });
});
