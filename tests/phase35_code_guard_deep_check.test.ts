import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  detectDeepCheckTools,
  parseCargoShortOutput,
  parseDartAnalyzeOutput,
  parseDotnetOutput,
  parseEslintJson,
  parseGoVetOutput,
  parseMypyOutput,
  parsePhpLintOutput,
  parsePythonSyntaxJson,
  parseRubyCheckOutput,
  parseRuffJson,
  parseShellCheckJson,
  parseTscOutput,
  resolveTsconfigTargets,
  runDeepChecksForWorkspace,
} from '../src/main/agents/codeGuardDeepCheck.ts';
import { buildCodeGuardFixPrompt } from '../src/renderer/src/lib/codeGuardPrompt.ts';

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), 'utf-8');
}

describe('Phase 35: Code Guard Deep Language Check', () => {
  it('accurately parses diagnostics from all 12 real language toolchains', () => {
    const ws = join(tmpdir(), 'sc-parse-test');

    const tsc = parseTscOutput(
      "src/app.ts(12,5): error TS2322: Type 'string' is not assignable to type 'number'.\nsrc/util.ts:4:1 - warning TS6133: unused",
      ws
    );
    assert.equal(tsc.length, 2);
    assert.equal(tsc[0]?.diagnosticCode, 'TS2322');
    assert.equal(tsc[0]?.line, 12);
    assert.equal(tsc[0]?.source, 'deep');
    assert.equal(tsc[1]?.severity, 'warning');

    const eslint = parseEslintJson(
      JSON.stringify([
        {
          filePath: join(ws, 'src/a.js'),
          messages: [{ ruleId: 'no-unused-vars', severity: 2, message: 'x unused', line: 7 }],
        },
      ]),
      ws
    );
    assert.equal(eslint.length, 1);
    assert.equal(eslint[0]?.diagnosticCode, 'no-unused-vars');
    assert.equal(eslint[0]?.severity, 'error');

    const dart = parseDartAnalyzeOutput(
      `ERROR|COMPILE_TIME_ERROR|UNDEFINED_IDENTIFIER|${join(ws, 'lib/main.dart')}|15|3|4|Undefined name 'foo'.\ninfo - Unused import - lib/util.dart:2:8 - unused_import`,
      ws
    );
    assert.equal(dart.length, 2);
    assert.equal(dart[0]?.severity, 'error');
    assert.equal(dart[0]?.line, 15);
    assert.equal(dart[1]?.severity, 'info');
    assert.equal(dart[1]?.diagnosticCode, 'unused_import');

    const ruff = parseRuffJson(
      JSON.stringify([
        { filename: join(ws, 'app.py'), code: 'F821', message: "Undefined name 'x'", location: { row: 9 } },
      ]),
      ws
    );
    assert.equal(ruff.length, 1);
    assert.equal(ruff[0]?.severity, 'error');
    assert.equal(ruff[0]?.line, 9);

    const pyAst = parsePythonSyntaxJson(
      JSON.stringify([{ file: join(ws, 'bad.py'), line: 3, msg: 'invalid syntax', type: 'SyntaxError' }]),
      ws
    );
    assert.equal(pyAst.length, 1);
    assert.equal(pyAst[0]?.line, 3);
    assert.equal(pyAst[0]?.diagnosticCode, 'SyntaxError');

    const mypy = parseMypyOutput('app.py:21: error: Incompatible types [assignment]', ws);
    assert.equal(mypy.length, 1);
    assert.equal(mypy[0]?.diagnosticCode, 'assignment');
    assert.equal(mypy[0]?.line, 21);

    const goVet = parseGoVetOutput('main.go:18:2: printf format %d has arg of wrong type string', ws);
    assert.equal(goVet.length, 1);
    assert.equal(goVet[0]?.line, 18);

    const cargo = parseCargoShortOutput(
      'src/main.rs:5:9: error[E0308]: mismatched types\nsrc/lib.rs:2:1: warning: unused import',
      ws
    );
    assert.equal(cargo.length, 2);
    assert.equal(cargo[0]?.diagnosticCode, 'E0308');
    assert.equal(cargo[1]?.severity, 'warning');

    const dotnet = parseDotnetOutput('Program.cs(14,7): error CS0103: The name does not exist [App.csproj]', ws);
    assert.equal(dotnet.length, 1);
    assert.equal(dotnet[0]?.diagnosticCode, 'CS0103');
    assert.equal(dotnet[0]?.line, 14);

    const php = parsePhpLintOutput(
      'Parse error: syntax error, unexpected end of file in index.php on line 11',
      join(ws, 'index.php'),
      ws
    );
    assert.equal(php.length, 1);
    assert.equal(php[0]?.line, 11);

    const ruby = parseRubyCheckOutput('app.rb:6: syntax error, unexpected end-of-input', join(ws, 'app.rb'), ws);
    assert.equal(ruby.length, 1);
    assert.equal(ruby[0]?.line, 6);

    const sh = parseShellCheckJson(
      JSON.stringify([{ file: join(ws, 'run.sh'), line: 4, level: 'warning', code: 2086, message: 'Double quote' }]),
      ws
    );
    assert.equal(sh.length, 1);
    assert.equal(sh[0]?.diagnosticCode, 'SC2086');
  });

  it('resolves tsconfig project references for ShowCode itself and executes real TypeScript check', async () => {
    const targets = resolveTsconfigTargets(process.cwd());
    assert.ok(targets.some((t) => t.endsWith('tsconfig.node.json')));
    assert.ok(targets.some((t) => t.endsWith('tsconfig.web.json')));

    const report = await runDeepChecksForWorkspace(process.cwd(), ['typescript']);
    assert.ok(report);
    const tsResult = report.results.find((r) => r.toolId === 'typescript');
    assert.ok(tsResult, 'Expected TypeScript result');
    assert.equal(tsResult.status, 'passed', `Expected clean tsc, got: ${tsResult.summary}`);
  });

  it('detects real Python SyntaxError via read-only AST check and honestly reports missing Go tool', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sc-deep-real-'));
    try {
      writeFileSync(join(dir, 'broken.py'), 'def oops(:\n  return 1\n', 'utf-8');
      writeFileSync(join(dir, 'go.mod'), 'module example.com/test\n\ngo 1.22\n', 'utf-8');
      writeFileSync(join(dir, 'main.go'), 'package main\nfunc main() {}\n', 'utf-8');

      const tools = await detectDeepCheckTools(dir);
      const pyTool = tools.find((t) => t.id === 'python-syntax');
      assert.ok(pyTool, 'Should detect python-syntax for *.py workspace');

      if (pyTool.installed) {
        const pyReport = await runDeepChecksForWorkspace(dir, ['python-syntax']);
        assert.ok(pyReport);
        const pyIssues = pyReport.issues.filter((i) => i.toolId === 'python-syntax');
        assert.ok(pyIssues.length >= 1, 'Real Python AST check must catch SyntaxError');
        assert.equal(pyIssues[0]?.relativePath, 'broken.py');
        assert.equal(pyIssues[0]?.severity, 'error');
        assert.equal(pyIssues[0]?.source, 'deep');
      }

      const goTool = tools.find((t) => t.id === 'go');
      assert.ok(goTool, 'Should detect Go toolchain for go.mod workspace');
      if (!goTool.installed) {
        const goReport = await runDeepChecksForWorkspace(dir, ['go']);
        const goRes = goReport?.results.find((r) => r.toolId === 'go');
        assert.equal(goRes?.status, 'missing');
        assert.ok(goTool.installCommand || goTool.docsUrl);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('tags deep issues clearly in combined EN and AR fix prompts and wires UI controls', () => {
    const promptEn = buildCodeGuardFixPrompt(
      [
        {
          id: 'deep:typescript:src/a.ts:12:TS2322',
          ruleId: 'deep-check',
          category: 'reliability',
          severity: 'error',
          filePath: 'C:/proj/src/a.ts',
          relativePath: 'src/a.ts',
          line: 12,
          titleEn: 'TypeScript (tsc) (TS2322)',
          titleAr: 'TypeScript (tsc) (TS2322)',
          detailEn: "Type 'string' is not assignable to type 'number'.",
          detailAr: "Type 'string' is not assignable to type 'number'.",
          source: 'deep',
          toolId: 'typescript',
          toolName: 'TypeScript (tsc)',
          diagnosticCode: 'TS2322',
        },
        {
          id: 'empty-catch:src/b.ts:4',
          ruleId: 'empty-catch',
          category: 'reliability',
          severity: 'error',
          filePath: 'C:/proj/src/b.ts',
          relativePath: 'src/b.ts',
          line: 4,
          titleEn: 'Empty catch block',
          titleAr: 'كتلة catch فارغة',
          detailEn: 'Swallows errors silently.',
          detailAr: 'تبتلع الأخطاء بصمت.',
        },
      ],
      'DemoApp',
      'en'
    );
    assert.match(promptEn, /\[ERROR \| DEEP · TypeScript \(tsc\) \| TS2322\]/);
    assert.match(promptEn, /\[ERROR \| empty-catch\]/);

    const promptAr = buildCodeGuardFixPrompt(
      [
        {
          id: 'deep:dart:lib/main.dart:5:unused_import',
          ruleId: 'deep-check',
          category: 'hygiene',
          severity: 'warning',
          filePath: 'C:/proj/lib/main.dart',
          relativePath: 'lib/main.dart',
          line: 5,
          titleEn: 'Dart Analyze (unused_import)',
          titleAr: 'Dart Analyze (unused_import)',
          detailEn: 'Unused import',
          detailAr: 'Unused import',
          source: 'deep',
          toolId: 'dart',
          toolName: 'Dart Analyze',
          diagnosticCode: 'unused_import',
        },
      ],
      'DemoApp',
      'ar'
    );
    assert.match(promptAr, /\[WARNING \| DEEP · Dart Analyze \| unused_import\]/);

    const viewSrc = read('src/renderer/src/components/review/CodeGuardView.tsx');
    assert.match(viewSrc, /codeGuardDeepCheckBtn/);
    assert.match(viewSrc, /codeGuardDeepBadge/);
    assert.match(viewSrc, /installDeepCodeGuardTool/);
    assert.match(viewSrc, /confirmInstallToolId/);
    assert.match(viewSrc, /codeGuardDeepVerified/);
    assert.match(viewSrc, /codeGuardDeepNotVerified/);
    assert.match(viewSrc, /Math\.min\(50, filteredIssues\.length\)/);
  });
});
