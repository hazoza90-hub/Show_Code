import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { computeNetLineDiff } from '../src/shared/lib/diffEngine.ts';
import { normalizeStatsKey, parseGitNumstat } from '../src/main/agents/gitDiffStats.ts';
import {
  analyzeWorkspaceProject,
  extractImportSpecifiers,
} from '../src/main/agents/projectAnalyzer.ts';
import { buildDisambiguatedLabels } from '../src/renderer/src/lib/fileLabels.ts';

describe('Phase 5: Git Numstat Parser', () => {
  it('parses modified, renamed, and skips binary entries cleanly', () => {
    const ws = resolve('C:\\proj\\zawhan');
    const raw = [
      '21\t21\tsrc/app/discover/page.tsx',
      '36\t12\tsrc/app/daily/page.tsx',
      '-\t-\tpublic/icon.png',
      '4\t1\tsrc/{old => new}/recommender.ts',
    ].join('\n');

    const parsed = parseGitNumstat(raw, ws);
    assert.deepEqual(
      parsed[normalizeStatsKey(join(ws, 'src/app/discover/page.tsx'))],
      { added: 21, removed: 21 }
    );
    assert.deepEqual(
      parsed[normalizeStatsKey(join(ws, 'src/app/daily/page.tsx'))],
      { added: 36, removed: 12 }
    );
    assert.deepEqual(
      parsed[normalizeStatsKey(join(ws, 'src/new/recommender.ts'))],
      { added: 4, removed: 1 }
    );
    assert.equal(parsed[normalizeStatsKey(join(ws, 'public/icon.png'))], undefined);
  });
});

describe('Phase 5: Net Session Diff Accounting', () => {
  it('computes net session diff without cumulative double-counting across repeated edits', () => {
    const v0 = ['line 1', 'line 2', 'line 3', 'line 4'].join('\n');
    const v1 = ['line 1', 'added A', 'added B', 'line 3', 'line 4'].join('\n');
    const v2 = ['line 1', 'added A updated', 'added B', 'added C', 'line 3', 'line 4'].join('\n');

    // Edit 1 (v0 -> v1): +2 / -1
    const step1 = computeNetLineDiff(v0, v1);
    assert.deepEqual(step1, { linesAdded: 2, linesRemoved: 1 });

    // Edit 2 (v0 -> v2): net is +3 / -1 (NOT step1 + step2 which would double-count)
    const net = computeNetLineDiff(v0, v2);
    assert.deepEqual(net, { linesAdded: 3, linesRemoved: 1 });
  });
});

describe('Phase 5: Duplicate File Label Disambiguation', () => {
  it('disambiguates repeated Next.js page.tsx paths while keeping unique names short', () => {
    const paths = [
      'C:\\proj\\app\\daily\\page.tsx',
      'C:\\proj\\app\\stats\\page.tsx',
      'C:\\proj\\app\\task\\[id]\\page.tsx',
      'C:\\proj\\lib\\recommender.ts',
    ];

    const labels = buildDisambiguatedLabels(paths);
    assert.equal(labels[paths[0]], 'daily/page.tsx');
    assert.equal(labels[paths[1]], 'stats/page.tsx');
    assert.equal(labels[paths[2]], '[id]/page.tsx');
    assert.equal(labels[paths[3]], 'recommender.ts');
  });
});

describe('Phase 5: Project Dependency Analyzer', () => {
  it('extracts TS/CSS/Python/Dart imports and resolves alias & relative edges', () => {
    const tsSpecs = extractImportSpecifiers(
      `import React from 'react';
       import { useMounted } from '@/hooks/useMounted';
       export * from './types';
       const mod = require('../lib/helper');`,
      'typescript'
    );
    assert.ok(tsSpecs.includes('react'));
    assert.ok(tsSpecs.includes('@/hooks/useMounted'));
    assert.ok(tsSpecs.includes('./types'));
    assert.ok(tsSpecs.includes('../lib/helper'));

    const pySpecs = extractImportSpecifiers(
      'from .utils import clean\nimport json, os as operating_sys',
      'python'
    );
    assert.ok(pySpecs.includes('.utils'));
    assert.ok(pySpecs.includes('json'));
    assert.ok(pySpecs.includes('os'));

    const tempRoot = mkdtempSync(join(tmpdir(), 'showcode-analyze-'));
    try {
      mkdirSync(join(tempRoot, 'src', 'hooks'), { recursive: true });
      mkdirSync(join(tempRoot, 'src', 'app', 'daily'), { recursive: true });

      writeFileSync(
        join(tempRoot, 'tsconfig.json'),
        JSON.stringify({
          compilerOptions: {
            baseUrl: '.',
            paths: { '@/*': ['./src/*'] },
          },
        }),
        'utf-8'
      );

      const hookFile = join(tempRoot, 'src', 'hooks', 'useMounted.ts');
      const helperFile = join(tempRoot, 'src', 'hooks', 'types.ts');
      const pageFile = join(tempRoot, 'src', 'app', 'daily', 'page.tsx');

      writeFileSync(helperFile, 'export type Ready = boolean;\n', 'utf-8');
      writeFileSync(
        hookFile,
        "import type { Ready } from './types';\nexport const useMounted = (): Ready => true;\n",
        'utf-8'
      );
      writeFileSync(
        pageFile,
        "import { useState } from 'react';\nimport { useMounted } from '@/hooks/useMounted';\nexport default function Page() { return useMounted(); }\n",
        'utf-8'
      );

      const analysis = analyzeWorkspaceProject(tempRoot);
      assert.ok(analysis);
      assert.equal(analysis.totalFiles, 4);

      const pageNode = analysis.nodes.find((n) => n.filePath === pageFile);
      const hookNode = analysis.nodes.find((n) => n.filePath === hookFile);
      const helperNode = analysis.nodes.find((n) => n.filePath === helperFile);

      assert.ok(pageNode);
      assert.ok(hookNode);
      assert.ok(helperNode);
      assert.deepEqual(pageNode.imports, [hookFile]);
      assert.deepEqual(pageNode.externalImports, ['react']);
      assert.deepEqual(hookNode.imports, [helperFile]);
      assert.deepEqual(hookNode.importedBy, [pageFile]);
      assert.deepEqual(helperNode.importedBy, [hookFile]);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
