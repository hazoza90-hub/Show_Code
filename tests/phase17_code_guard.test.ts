import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_SETTINGS } from '../src/shared/constants/defaults.ts';
import {
  auditSingleFileContent,
  auditWorkspaceCodeGuard,
  initProjectRulesFile,
  isExcludedMetaOrGeneratedFile,
  loadEffectiveCodeGuardConfig,
} from '../src/main/agents/codeGuardAnalyzer.ts';
import { buildCodeGuardFixPrompt } from '../src/renderer/src/lib/codeGuardPrompt.ts';

describe('Phase 17: Code Guard Static Engine, Project Rules & Verification Prompt', () => {
  it('sets safe, non-noisy defaults for Code Guard settings', () => {
    assert.equal(DEFAULT_SETTINGS.codeGuard.enabled, true);
    assert.equal(DEFAULT_SETTINGS.codeGuard.liveScanEnabled, true);
    assert.equal(DEFAULT_SETTINGS.codeGuard.liveAlertMode, 'quiet-security-only');
    assert.equal(DEFAULT_SETTINGS.codeGuard.promptLanguage, 'en');
    assert.equal(DEFAULT_SETTINGS.codeGuard.excludeMetaAndGenerated, true);
    assert.equal(DEFAULT_SETTINGS.codeGuard.maxFileLinesWarn, 400);
    assert.equal(DEFAULT_SETTINGS.codeGuard.maxFileLinesError, 700);
    assert.equal(DEFAULT_SETTINGS.codeGuard.maxFunctionLines, 70);
    assert.equal(DEFAULT_SETTINGS.codeGuard.maxNestingDepth, 5);
    assert.equal(DEFAULT_SETTINGS.codeGuard.maxParameters, 6);
  });

  it('detects secrets, empty catch blocks, AI placeholders, type bypasses, and complexity accurately', () => {
    // Construct test tokens dynamically so static repository scans don't treat test literals as real keys
    const fakeAws = 'AKIA' + '1234567890ABCDEF';
    const fakePath = 'C:\\Users\\' + 'devperson' + '\\Desktop\\data.json';

    const tsSample = [
      `const key = "${fakeAws}";`,
      `const p = "${fakePath}";`,
      'export function overlyLong(a, b, c, d, e, f, g) {',
      '  // @ts-ignore',
      '  // TODO: implement retry logic',
      '  try {',
      '    if (a) {',
      '      if (b) {',
      '        if (c) {',
      '          if (d) {',
      '            if (e) {',
      '              if (f) {',
      '                return 1;',
      '              }',
      '            }',
      '          }',
      '        }',
      '      }',
      '    }',
      '  } catch (err) {}',
      '}',
    ].join('\n');

    const issues = auditSingleFileContent(
      'C:\\proj\\src\\worker.ts',
      'src/worker.ts',
      tsSample,
      DEFAULT_SETTINGS.codeGuard
    );

    const ruleIds = new Set(issues.map((i) => i.ruleId));
    assert.ok(ruleIds.has('hardcoded-secret'));
    assert.ok(ruleIds.has('hardcoded-machine-path'));
    assert.ok(ruleIds.has('max-parameters'));
    assert.ok(ruleIds.has('type-safety-bypass'));
    assert.ok(ruleIds.has('ai-placeholder'));
    assert.ok(ruleIds.has('max-nesting-depth'));
    assert.ok(ruleIds.has('empty-catch'));

    // Destructured props object should count as 1 parameter (zero false positive)
    const reactComponent = [
      'export function UserCard({ a, b, c, d, e, f, g, h }: Props) {',
      '  try { return a; } catch { /* intentional */ }',
      '}',
    ].join('\n');
    const cleanIssues = auditSingleFileContent(
      'C:\\proj\\src\\UserCard.tsx',
      'src/UserCard.tsx',
      reactComponent,
      DEFAULT_SETTINGS.codeGuard
    );
    assert.equal(
      cleanIssues.some((i) => i.ruleId === 'max-parameters' || i.ruleId === 'empty-catch'),
      false
    );
  });

  it('respects excludeMetaAndGenerated toggle for translations, tests, and generated files', () => {
    assert.equal(isExcludedMetaOrGeneratedFile('src/i18n/translations.ts'), true);
    assert.equal(isExcludedMetaOrGeneratedFile('tests/phase1.test.ts'), true);
    assert.equal(isExcludedMetaOrGeneratedFile('lib/model.g.dart'), true);
    assert.equal(isExcludedMetaOrGeneratedFile('src/services/auth.ts'), false);

    const bigTranslations = Array.from({ length: 450 }, (_, i) => `const k${i} = "v";`).join('\n');

    const excludedRes = auditSingleFileContent(
      'C:\\proj\\src\\i18n\\translations.ts',
      'src/i18n/translations.ts',
      bigTranslations,
      { ...DEFAULT_SETTINGS.codeGuard, excludeMetaAndGenerated: true }
    );
    assert.equal(excludedRes.length, 0);

    const includedRes = auditSingleFileContent(
      'C:\\proj\\src\\i18n\\translations.ts',
      'src/i18n/translations.ts',
      bigTranslations,
      { ...DEFAULT_SETTINGS.codeGuard, excludeMetaAndGenerated: false }
    );
    assert.equal(includedRes.some((i) => i.ruleId === 'max-file-lines'), true);
  });

  it('audits workspace circular deps, .env hygiene, and .showcode-rules.json overrides', () => {
    const ws = mkdtempSync(join(tmpdir(), 'showcode-cg-ws-'));
    try {
      mkdirSync(join(ws, 'src'), { recursive: true });
      writeFileSync(join(ws, '.env'), 'PORT=3000\n', 'utf-8');
      writeFileSync(
        join(ws, 'src', 'a.ts'),
        "import { b } from './b';\nexport const a = () => b();\n",
        'utf-8'
      );
      writeFileSync(
        join(ws, 'src', 'b.ts'),
        "import { a } from './a';\nexport const b = () => a();\n",
        'utf-8'
      );
      writeFileSync(
        join(ws, 'src', 'py_mod.py'),
        'def fail_silent():\n    try:\n        x = 1\n    except Exception:\n        pass\n',
        'utf-8'
      );

      const report = auditWorkspaceCodeGuard(ws, DEFAULT_SETTINGS.codeGuard);
      assert.ok(report);
      const ruleIds = new Set(report.issues.map((i) => i.ruleId));
      assert.ok(ruleIds.has('missing-gitignore'));
      assert.ok(ruleIds.has('env-not-gitignored'));
      assert.ok(ruleIds.has('circular-dependency'));
      assert.ok(ruleIds.has('empty-catch'));
      assert.equal(report.hasProjectRulesFile, false);

      // Test .showcode-rules.json creation & override
      const initRes = initProjectRulesFile(ws, DEFAULT_SETTINGS.codeGuard);
      assert.equal(initRes.ok, true);
      assert.equal(initRes.created, true);
      assert.ok(existsSync(initRes.filePath));

      // Non-destructive on second call
      const initAgain = initProjectRulesFile(ws, DEFAULT_SETTINGS.codeGuard);
      assert.equal(initAgain.created, false);

      writeFileSync(
        initRes.filePath,
        JSON.stringify({
          maxFileLinesWarn: 250,
          disabledRules: ['missing-gitignore'],
        }),
        'utf-8'
      );
      const loaded = loadEffectiveCodeGuardConfig(ws, DEFAULT_SETTINGS.codeGuard);
      assert.equal(loaded.hasProjectRulesFile, true);
      assert.equal(loaded.config.maxFileLinesWarn, 250);
      assert.ok(loaded.config.disabledRules.includes('missing-gitignore'));

      const reportAfterOverride = auditWorkspaceCodeGuard(ws, DEFAULT_SETTINGS.codeGuard);
      assert.ok(reportAfterOverride);
      assert.equal(reportAfterOverride.hasProjectRulesFile, true);
      assert.equal(
        reportAfterOverride.issues.some((i) => i.ruleId === 'missing-gitignore'),
        false
      );
    } finally {
      rmSync(ws, { recursive: true, force: true });
    }
  });

  it('builds verification-first fix prompts in EN (default) and AR instructing AI not to apply blindly', () => {
    const sampleIssues = auditSingleFileContent(
      'C:\\proj\\src\\demo.ts',
      'src/demo.ts',
      'try { work(); } catch (e) {}',
      DEFAULT_SETTINGS.codeGuard
    );

    const promptEn = buildCodeGuardFixPrompt(sampleIssues, 'DemoApp', 'en');
    assert.match(promptEn, /Do NOT apply these blindly/i);
    assert.match(promptEn, /discuss them with me/i);
    assert.match(promptEn, /src\/demo\.ts:1/);

    const promptAr = buildCodeGuardFixPrompt(sampleIssues, 'DemoApp', 'ar');
    assert.match(promptAr, /لا تطبق أي تعديل بشكل أعمى/);
    assert.match(promptAr, /ناقشني فيها/);
    assert.match(promptAr, /src\/demo\.ts:1/);
  });

  it('produces zero false positives on regex literals, template strings, nested objects/JSX, demo paths, scripts, and release folders', () => {
    const cleanCode = [
      'const pat1 = /dangerouslySetInnerHTML/;',
      'const pat2 = /@ts-ignore\\b/;',
      'const msg = "Avoid eval() and @ts-ignore in production";',
      'const sampleDemoPath = "C:\\\\Users\\\\dev\\\\Projects\\\\demo";',
      'const psBootstrap = `',
      '  try { CloseHandle(); } catch {}',
      '`;',
      'export function renderNestedUi() {',
      '  const cfg = { a: { b: { c: { d: { e: { f: { g: 1 } } } } } } };',
      '  return <div style={{ color: cfg.a ? "red" : "blue" }}>ok</div>;',
      '}',
    ].join('\n');

    const fpIssues = auditSingleFileContent(
      'C:\\proj\\src\\clean.tsx',
      'src/clean.tsx',
      cleanCode,
      DEFAULT_SETTINGS.codeGuard
    );
    assert.equal(fpIssues.length, 0);

    // Confirm real 6-level if nesting inside a function STILL fires once cleanly
    const realDeep = [
      'export function deepIfs(a: boolean) {',
      '  if (a) {',
      '    if (a) {',
      '      if (a) {',
      '        if (a) {',
      '          if (a) {',
      '            if (a) {',
      '              return 1;',
      '            }',
      '          }',
      '        }',
      '      }',
      '    }',
      '  }',
      '}',
    ].join('\n');
    const deepIssues = auditSingleFileContent(
      'C:\\proj\\src\\deep.ts',
      'src/deep.ts',
      realDeep,
      DEFAULT_SETTINGS.codeGuard
    );
    assert.equal(
      deepIssues.filter((i) => i.ruleId === 'max-nesting-depth').length,
      1
    );

    // Confirm release/ artifacts are ignored and scripts/ files are not marked orphan-file
    const ws = mkdtempSync(join(tmpdir(), 'showcode-cg-fp-'));
    try {
      mkdirSync(join(ws, 'release'), { recursive: true });
      mkdirSync(join(ws, 'scripts'), { recursive: true });
      mkdirSync(join(ws, 'src'), { recursive: true });
      writeFileSync(join(ws, '.gitignore'), 'node_modules\n', 'utf-8');
      writeFileSync(join(ws, 'README.md'), '# Demo\n', 'utf-8');
      writeFileSync(
        join(ws, 'release', 'builder-debug.yml'),
        'script: "C:\\\\Users\\\\actualperson\\\\dist"\n',
        'utf-8'
      );
      writeFileSync(join(ws, 'scripts', 'tool.mjs'), 'export const t = 1;\n', 'utf-8');
      for (let i = 0; i < 6; i += 1) {
        writeFileSync(
          join(ws, 'src', `m${i}.ts`),
          i === 0 ? "import './m1';\nexport const x = 0;\n" : `export const v${i} = ${i};\n`,
          'utf-8'
        );
      }
      const rep = auditWorkspaceCodeGuard(ws, DEFAULT_SETTINGS.codeGuard);
      assert.ok(rep);
      assert.equal(
        rep.issues.some((i) => i.relativePath.includes('builder-debug.yml')),
        false
      );
      assert.equal(
        rep.issues.some(
          (i) => i.ruleId === 'orphan-file' && i.relativePath.includes('scripts/tool.mjs')
        ),
        false
      );
    } finally {
      rmSync(ws, { recursive: true, force: true });
    }
  });
});
