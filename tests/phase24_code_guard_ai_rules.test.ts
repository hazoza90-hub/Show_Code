import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_SETTINGS } from '../src/shared/constants/defaults.ts';
import {
  auditFileCodeGuard,
  auditWorkspaceCodeGuard,
  ignoreCodeGuardIssue,
  unignoreCodeGuardIssue,
  PROJECT_RULES_FILENAME,
} from '../src/main/agents/codeGuardAnalyzer.ts';

describe('Phase 24: Code Guard AI Rules (Batch 1), Session Filter & Ignore/Restore', () => {
  it('detects React hook after early return and conditional hook without flagging useEffect cleanup', () => {
    const dir = mkdtempSync(join(tmpdir(), 'showcode-p24-hooks-'));
    try {
      const badAfterReturn = [
        'import { useMemo, useState } from "react";',
        'export function BadPanel({ items }: { items: string[] }) {',
        '  const [open, setOpen] = useState(false);',
        '  if (items.length === 0) {',
        '    return null;',
        '  }',
        '  const count = useMemo(() => items.length, [items]);',
        '  return <div>{open ? count : 0}</div>;',
        '}',
      ].join('\n');

      const badConditional = [
        'import { useEffect } from "react";',
        'export function BadEffect({ enabled }: { enabled: boolean }) {',
        '  if (enabled) {',
        '    useEffect(() => {',
        '      console.info("on");',
        '    }, []);',
        '  }',
        '  return <div />;',
        '}',
      ].join('\n');

      const goodComponent = [
        'import { useEffect, useMemo } from "react";',
        'export function GoodPanel({ items }: { items: string[] }) {',
        '  const count = useMemo(() => items.length, [items]);',
        '  useEffect(() => {',
        '    const id = setTimeout(() => {}, 10);',
        '    return () => clearTimeout(id);',
        '  }, []);',
        '  if (items.length === 0) return null;',
        '  return <div>{count}</div>;',
        '}',
      ].join('\n');

      const afterIssues = auditFileCodeGuard(
        dir,
        join(dir, 'BadPanel.tsx'),
        badAfterReturn,
        DEFAULT_SETTINGS.codeGuard
      ).filter((i) => i.ruleId === 'react-hooks-violation');
      assert.equal(afterIssues.length, 1);
      assert.equal(afterIssues[0]?.line, 7);
      assert.equal(afterIssues[0]?.severity, 'error');

      const condIssues = auditFileCodeGuard(
        dir,
        join(dir, 'BadEffect.tsx'),
        badConditional,
        DEFAULT_SETTINGS.codeGuard
      ).filter((i) => i.ruleId === 'react-hooks-violation');
      assert.equal(condIssues.length, 1);
      assert.equal(condIssues[0]?.line, 4);

      const goodIssues = auditFileCodeGuard(
        dir,
        join(dir, 'GoodPanel.tsx'),
        goodComponent,
        DEFAULT_SETTINGS.codeGuard
      ).filter((i) => i.ruleId === 'react-hooks-violation');
      assert.equal(goodIssues.length, 0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('detects hallucinated npm/Dart dependencies and broken local imports while allowing valid ones', () => {
    const dir = mkdtempSync(join(tmpdir(), 'showcode-p24-deps-'));
    try {
      mkdirSync(join(dir, 'src'), { recursive: true });
      writeFileSync(
        join(dir, 'package.json'),
        JSON.stringify({ name: 'demo', dependencies: { react: '^19.0.0' } }, null, 2)
      );
      writeFileSync(
        join(dir, 'tsconfig.json'),
        JSON.stringify({ compilerOptions: { paths: { '@shared/*': ['src/shared/*'] } } }, null, 2)
      );
      writeFileSync(join(dir, 'src', 'realHelper.ts'), 'export const real = 1;\n');
      writeFileSync(
        join(dir, 'src', 'app.ts'),
        [
          "import React from 'react';",
          "import { readFileSync } from 'node:fs';",
          "import { foo } from '@shared/foo';",
          "import { real } from './realHelper.js';",
          "import ghost from 'ghost-ai-pkg';",
          "import { missing } from './does-not-exist';",
          'export { React, readFileSync, foo, real, ghost, missing };',
        ].join('\n')
      );

      mkdirSync(join(dir, 'flutter_sub', 'lib'), { recursive: true });
      writeFileSync(
        join(dir, 'flutter_sub', 'pubspec.yaml'),
        ['name: my_app', 'dependencies:', '  http: ^1.2.0', ''].join('\n')
      );
      writeFileSync(
        join(dir, 'flutter_sub', 'lib', 'main.dart'),
        [
          "import 'package:flutter/material.dart';",
          "import 'package:my_app/main.dart';",
          "import 'package:http/http.dart';",
          "import 'package:ghost_dart_pkg/ghost.dart';",
          'void main() {}',
        ].join('\n')
      );

      const report = auditWorkspaceCodeGuard(dir, DEFAULT_SETTINGS.codeGuard);
      assert.ok(report);

      const depIssues = report.issues.filter((i) => i.ruleId === 'hallucinated-dependency');
      assert.equal(depIssues.length, 2);
      assert.ok(depIssues.some((i) => i.titleEn.includes('ghost-ai-pkg')));
      assert.ok(depIssues.some((i) => i.titleEn.includes('ghost_dart_pkg')));

      const brokenIssues = report.issues.filter((i) => i.ruleId === 'broken-local-import');
      assert.equal(brokenIssues.length, 1);
      assert.ok(brokenIssues[0]?.titleEn.includes('./does-not-exist'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('catches silent-test-skip even when excludeMetaAndGenerated is true', () => {
    const dir = mkdtempSync(join(tmpdir(), 'showcode-p24-skip-'));
    try {
      mkdirSync(join(dir, 'tests'), { recursive: true });
      writeFileSync(
        join(dir, 'tests', 'sample.test.ts'),
        [
          "it.skip('hides failure', () => {});",
          "test('passes normally', () => {});",
        ].join('\n')
      );
      writeFileSync(
        join(dir, 'tests', 'test_py.py'),
        ['@pytest.mark.skip(reason="temp")', 'def test_x():', '    pass'].join('\n')
      );

      const report = auditWorkspaceCodeGuard(dir, DEFAULT_SETTINGS.codeGuard);
      assert.ok(report);
      const skips = report.issues.filter((i) => i.ruleId === 'silent-test-skip');
      assert.equal(skips.length, 2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('persists ignore and restore actions in .showcode-rules.json and updates report counts', () => {
    const dir = mkdtempSync(join(tmpdir(), 'showcode-p24-ignore-'));
    try {
      mkdirSync(join(dir, 'src'), { recursive: true });
      const file = join(dir, 'src', 'bad.ts');
      writeFileSync(file, 'try { doWork(); } catch {}\n');

      const before = auditWorkspaceCodeGuard(dir, DEFAULT_SETTINGS.codeGuard);
      assert.ok(before);
      assert.ok(before.issues.some((i) => i.ruleId === 'empty-catch' && i.relativePath === 'src/bad.ts'));

      const ign = ignoreCodeGuardIssue(dir, 'empty-catch', 'src/bad.ts', DEFAULT_SETTINGS.codeGuard);
      assert.equal(ign.ok, true);

      const rulesJson = JSON.parse(readFileSync(join(dir, PROJECT_RULES_FILENAME), 'utf-8'));
      assert.equal(rulesJson.ignoredIssues.length, 1);

      const afterIgnore = auditWorkspaceCodeGuard(dir, DEFAULT_SETTINGS.codeGuard);
      assert.ok(afterIgnore);
      assert.equal(afterIgnore.ignoredCount, 1);
      assert.equal(
        afterIgnore.issues.some((i) => i.ruleId === 'empty-catch' && i.relativePath === 'src/bad.ts'),
        false
      );
      assert.equal(
        auditFileCodeGuard(dir, file, 'try { doWork(); } catch {}\n', DEFAULT_SETTINGS.codeGuard).some(
          (i) => i.ruleId === 'empty-catch'
        ),
        false
      );

      const unign = unignoreCodeGuardIssue(dir, 'empty-catch', 'src/bad.ts');
      assert.equal(unign.ok, true);

      const afterRestore = auditWorkspaceCodeGuard(dir, DEFAULT_SETTINGS.codeGuard);
      assert.ok(afterRestore);
      assert.equal(afterRestore.ignoredCount, 0);
      assert.ok(
        afterRestore.issues.some((i) => i.ruleId === 'empty-catch' && i.relativePath === 'src/bad.ts')
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('defaults CodeGuardView scope filter to All Project and wires Session + Ignore controls', () => {
    const viewSrc = readFileSync(
      join(process.cwd(), 'src', 'renderer', 'src', 'components', 'review', 'CodeGuardView.tsx'),
      'utf-8'
    );
    assert.ok(viewSrc.includes("useState<'all' | 'session'>('all')"));
    assert.ok(viewSrc.includes("t('codeGuardScopeAll')"));
    assert.ok(viewSrc.includes("t('codeGuardScopeSession')"));
    assert.ok(viewSrc.includes('handleIgnoreIssue'));
    assert.ok(viewSrc.includes('handleUnignoreIssue'));
  });
});
