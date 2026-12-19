import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_SETTINGS } from '../src/shared/constants/defaults.ts';
import {
  auditFileCodeGuard,
  auditWorkspaceCodeGuard,
} from '../src/main/agents/codeGuardAnalyzer.ts';

describe('Phase 25: Code Guard Batch 2 AI Rules & Session Dropdown Polish', () => {
  it('defaults maxDuplicateLines to 25', () => {
    assert.equal(DEFAULT_SETTINGS.codeGuard.maxDuplicateLines, 25);
  });

  it('detects missing cleanup in React useEffect and Flutter State while allowing cleanups', () => {
    const dir = mkdtempSync(join(tmpdir(), 'showcode-p25-clean-'));
    try {
      const badReact = [
        'import { useEffect } from "react";',
        'export function Ticker() {',
        '  useEffect(() => {',
        '    setInterval(() => tick(), 1000);',
        '  }, []);',
        '  return null;',
        '}',
      ].join('\n');

      const goodReact = [
        'import { useEffect } from "react";',
        'export function GoodTicker() {',
        '  useEffect(() => {',
        '    const id = setInterval(() => tick(), 1000);',
        '    return () => clearInterval(id);',
        '  }, []);',
        '  return null;',
        '}',
      ].join('\n');

      const onceListener = [
        'import { useEffect } from "react";',
        'export function Once() {',
        '  useEffect(() => {',
        '    window.addEventListener("load", init, { once: true });',
        '  }, []);',
        '  return null;',
        '}',
      ].join('\n');

      const badDart = [
        'class _MyFormState extends State<MyForm> {',
        '  final TextEditingController _nameCtrl = TextEditingController();',
        '  @override',
        '  Widget build(BuildContext context) => Container();',
        '}',
      ].join('\n');

      const goodDart = [
        'class _GoodFormState extends State<GoodForm> {',
        '  final TextEditingController _nameCtrl = TextEditingController();',
        '  @override',
        '  void dispose() {',
        '    _nameCtrl.dispose();',
        '    super.dispose();',
        '  }',
        '}',
      ].join('\n');

      assert.equal(
        auditFileCodeGuard(dir, join(dir, 'Ticker.tsx'), badReact, DEFAULT_SETTINGS.codeGuard).filter(
          (i) => i.ruleId === 'missing-cleanup'
        ).length,
        1
      );
      assert.equal(
        auditFileCodeGuard(dir, join(dir, 'GoodTicker.tsx'), goodReact, DEFAULT_SETTINGS.codeGuard).filter(
          (i) => i.ruleId === 'missing-cleanup'
        ).length,
        0
      );
      assert.equal(
        auditFileCodeGuard(dir, join(dir, 'Once.tsx'), onceListener, DEFAULT_SETTINGS.codeGuard).filter(
          (i) => i.ruleId === 'missing-cleanup'
        ).length,
        0
      );
      assert.equal(
        auditFileCodeGuard(dir, join(dir, 'bad_form.dart'), badDart, DEFAULT_SETTINGS.codeGuard).filter(
          (i) => i.ruleId === 'missing-cleanup'
        ).length,
        1
      );
      assert.equal(
        auditFileCodeGuard(dir, join(dir, 'good_form.dart'), goodDart, DEFAULT_SETTINGS.codeGuard).filter(
          (i) => i.ruleId === 'missing-cleanup'
        ).length,
        0
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('detects SQL injection concatenation and unsafe HTML injection without flagging safe usages', () => {
    const dir = mkdtempSync(join(tmpdir(), 'showcode-p25-sec-'));
    try {
      const badTs = [
        'const q1 = `SELECT * FROM users WHERE id = ${userId}`;',
        'const q2 = "DELETE FROM sessions WHERE token = " + tok;',
        'const q3 = sql`SELECT * FROM users WHERE id = ${userId}`;',
        'el.innerHTML = userInput;',
        'el.innerHTML = "";',
        'el.innerHTML = DOMPurify.sanitize(userInput);',
        'const view = <div dangerouslySetInnerHTML={{ __html: rawHtml }} />;',
        'const safe = <div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(rawHtml) }} />;',
      ].join('\n');

      const tsIssues = auditFileCodeGuard(dir, join(dir, 'db.tsx'), badTs, DEFAULT_SETTINGS.codeGuard);
      const sqlIssues = tsIssues.filter((i) => i.ruleId === 'sql-injection-concat');
      const htmlIssues = tsIssues.filter((i) => i.ruleId === 'unsafe-html-injection');
      assert.equal(sqlIssues.length, 2);
      assert.equal(htmlIssues.length, 2);

      const badPy = [
        'q = f"SELECT * FROM accounts WHERE email = {email}"',
        'safe_q = "SELECT * FROM accounts WHERE email = %s"',
      ].join('\n');
      const pySql = auditFileCodeGuard(dir, join(dir, 'db.py'), badPy, DEFAULT_SETTINGS.codeGuard).filter(
        (i) => i.ruleId === 'sql-injection-concat'
      );
      assert.equal(pySql.length, 1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('detects 25+ line duplicate code blocks across files as warning and respects threshold', () => {
    const dir = mkdtempSync(join(tmpdir(), 'showcode-p25-dup-'));
    try {
      mkdirSync(join(dir, 'src'), { recursive: true });
      const block = Array.from(
        { length: 28 },
        (_, i) => `  const step_${i} = computeValue_${i}(input, ${i + 1});`
      ).join('\n');
      writeFileSync(join(dir, 'src', 'a.ts'), `export function runA(input: number) {\n${block}\n  return step_0;\n}\n`);
      writeFileSync(join(dir, 'src', 'b.ts'), `export function runB(input: number) {\n${block}\n  return step_0;\n}\n`);

      const report = auditWorkspaceCodeGuard(dir, DEFAULT_SETTINGS.codeGuard);
      assert.ok(report);
      const dups = report.issues.filter((i) => i.ruleId === 'duplicate-code-block');
      assert.equal(dups.length, 1);
      assert.equal(dups[0]?.severity, 'warning');

      const raised = auditWorkspaceCodeGuard(dir, {
        ...DEFAULT_SETTINGS.codeGuard,
        maxDuplicateLines: 40,
      });
      assert.equal(
        raised?.issues.filter((i) => i.ruleId === 'duplicate-code-block').length,
        0
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('shows General Chat badge and real conversation title in TitleBar session dropdown', () => {
    const tbSrc = readFileSync(
      join(process.cwd(), 'src', 'renderer', 'src', 'components', 'layout', 'TitleBar.tsx'),
      'utf-8'
    );
    assert.ok(tbSrc.includes("t('sessionGeneralChatBadge')"));
    assert.ok(tbSrc.includes('!sess.workspacePath && sess.title?.trim()'));
    assert.ok(tbSrc.includes('dir="auto"'));
  });
});
