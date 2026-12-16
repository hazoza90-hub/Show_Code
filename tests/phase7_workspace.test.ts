import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  detectProjectRoot,
  isExternalDependencyOrCachePath,
} from '../src/main/agents/fileSnapshotCache.ts';

describe('Phase 7: Workspace Root & External Cache Classification', () => {
  it('identifies dependency, pub cache, and agent internal paths while keeping normal workspaces', () => {
    assert.equal(
      isExternalDependencyOrCachePath(
        'C:\\Users\\hazoz\\AppData\\Local\\Pub\\Cache\\hosted\\pub.dev\\media_kit_video-2.0.1\\lib\\video.dart'
      ),
      true
    );
    assert.equal(
      isExternalDependencyOrCachePath('C:\\projectapps\\app\\node_modules\\react\\index.js'),
      true
    );
    assert.equal(
      isExternalDependencyOrCachePath('C:\\Users\\hazoz\\.gradle\\caches\\foo.gradle'),
      true
    );
    assert.equal(
      isExternalDependencyOrCachePath('C:\\Users\\hazoz\\.cargo\\registry\\src\\lib.rs'),
      true
    );
    assert.equal(
      isExternalDependencyOrCachePath('C:\\projectapps\\app_islam-main\\lib\\main.dart'),
      false
    );
  });

  it('resolves outer .git workspace over nested sub-packages and returns null for loose or cached files', () => {
    const base = mkdtempSync(join(tmpdir(), 'showcode-root-'));
    try {
      const repoRoot = join(base, 'my-flutter-app');
      const nestedPkg = join(repoRoot, 'packages', 'media_kit_player', 'lib');
      mkdirSync(join(repoRoot, '.git'), { recursive: true });
      mkdirSync(nestedPkg, { recursive: true });
      writeFileSync(join(repoRoot, 'pubspec.yaml'), 'name: my_app\n', 'utf-8');
      writeFileSync(
        join(repoRoot, 'packages', 'media_kit_player', 'pubspec.yaml'),
        'name: media_kit_player\n',
        'utf-8'
      );
      const nestedFile = join(nestedPkg, 'player.dart');
      writeFileSync(nestedFile, 'class Player {}', 'utf-8');

      // Should resolve to outer git root, NOT packages/media_kit_player
      assert.equal(detectProjectRoot(nestedFile), repoRoot);

      // Loose file with no project markers -> null
      const looseDir = join(base, 'loose-scratch');
      mkdirSync(looseDir, { recursive: true });
      const looseFile = join(looseDir, 'notes.txt');
      writeFileSync(looseFile, 'hello', 'utf-8');
      assert.equal(detectProjectRoot(looseFile), null);

      // Inside node_modules -> null even with package.json present
      const modPkg = join(repoRoot, 'node_modules', 'some-pkg');
      mkdirSync(modPkg, { recursive: true });
      writeFileSync(join(modPkg, 'package.json'), '{"name":"some-pkg"}', 'utf-8');
      assert.equal(detectProjectRoot(join(modPkg, 'index.js')), null);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
});
