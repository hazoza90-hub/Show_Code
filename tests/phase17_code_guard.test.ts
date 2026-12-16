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
});
