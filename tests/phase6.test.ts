import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scanWorkspaceTree } from '../src/main/agents/fileSnapshotCache.ts';
import {
  analyzeWorkspaceProject,
  extractImportSpecifiers,
} from '../src/main/agents/projectAnalyzer.ts';

describe('Phase 6: Multi-Language Zero-Hallucination Static Dependency Analysis', () => {
  it('resolves Dart/Flutter package:<app>/ imports from pubspec.yaml into lib/ while keeping package:flutter external', () => {
    const root = mkdtempSync(join(tmpdir(), 'showcode-flutter-'));
    try {
      mkdirSync(join(root, 'lib', 'screens', 'radio', 'video', 'widgets'), {
        recursive: true,
      });

      writeFileSync(
        join(root, 'pubspec.yaml'),
        'name: islamic_app\ndependencies:\n  flutter:\n    sdk: flutter\n',
        'utf-8'
      );

      const overlayFile = join(
        root,
        'lib',
        'screens',
        'radio',
        'video',
        'widgets',
        'global_youtube_player_overlay.dart'
      );
      const sessionFile = join(root, 'lib', 'screens', 'radio', 'session.dart');
      const mainFile = join(root, 'lib', 'main.dart');

      writeFileSync(
        sessionFile,
        "import 'package:flutter/foundation.dart';\nclass YoutubePlayerSession {}\n",
        'utf-8'
      );
      writeFileSync(
        overlayFile,
        "import 'package:flutter/material.dart';\nimport 'package:islamic_app/screens/radio/session.dart';\nclass OverlayWidget {}\n",
        'utf-8'
      );
      writeFileSync(
        mainFile,
        "import 'package:islamic_app/screens/radio/video/widgets/global_youtube_player_overlay.dart';\nvoid main() {}\n",
        'utf-8'
      );

      const analysis = analyzeWorkspaceProject(root);
      assert.ok(analysis);

      const overlayNode = analysis.nodes.find((n) => n.filePath === overlayFile);
      const sessionNode = analysis.nodes.find((n) => n.filePath === sessionFile);
      const mainNode = analysis.nodes.find((n) => n.filePath === mainFile);

      assert.ok(overlayNode && sessionNode && mainNode);
      assert.deepEqual(overlayNode.imports, [sessionFile]);
      assert.deepEqual(overlayNode.importedBy, [mainFile]);
      assert.deepEqual(overlayNode.externalImports, ['package:flutter']);
      assert.equal(
        overlayNode.externalImports.includes('package:islamic_app'),
        false
      );
      assert.deepEqual(sessionNode.importedBy, [overlayFile]);

      // Verify deep nested tree (depth > 4) is included in scanWorkspaceTree without silent truncation
      const tree = scanWorkspaceTree(root);
      const hasFile = JSON.stringify(tree).includes('global_youtube_player_overlay.dart');
      assert.equal(hasFile, true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('resolves Go, Rust, C++, Python __init__, and TS ESM .js->.ts imports strictly to real files', () => {
    const root = mkdtempSync(join(tmpdir(), 'showcode-polyglot-'));
    try {
      mkdirSync(join(root, 'src', 'pkg', 'auth'), { recursive: true });
      mkdirSync(join(root, 'py_pkg'), { recursive: true });

      // TypeScript ESM .js -> .ts
      const tsIndex = join(root, 'src', 'index.ts');
      const tsHelper = join(root, 'src', 'helper.ts');
      writeFileSync(tsHelper, 'export const ok = true;\n', 'utf-8');
      writeFileSync(tsIndex, "import { ok } from './helper.js';\n", 'utf-8');

      // Go module import
      writeFileSync(join(root, 'go.mod'), 'module example.com/myservice\n', 'utf-8');
      const goMain = join(root, 'main.go');
      const goAuth = join(root, 'src', 'pkg', 'auth', 'auth.go');
      writeFileSync(goAuth, 'package auth\nfunc Verify() {}\n', 'utf-8');
      writeFileSync(
        goMain,
        'package main\nimport (\n  "fmt"\n  "example.com/myservice/src/pkg/auth"\n)\n',
        'utf-8'
      );

      // Rust mod + crate::
      const rsMain = join(root, 'src', 'main.rs');
      const rsCfg = join(root, 'src', 'cfg.rs');
      writeFileSync(rsCfg, 'pub struct Config;\n', 'utf-8');
      writeFileSync(rsMain, 'mod cfg;\nuse crate::cfg::Config;\n', 'utf-8');

      // C++ local header vs system header
      const cppMain = join(root, 'src', 'engine.cpp');
      const cppHdr = join(root, 'src', 'engine.h');
      writeFileSync(cppHdr, '#pragma once\n', 'utf-8');
      writeFileSync(cppMain, '#include <vector>\n#include "engine.h"\n', 'utf-8');

      // Python __init__.py package
      const pyInit = join(root, 'py_pkg', '__init__.py');
      const pyApp = join(root, 'app.py');
      writeFileSync(pyInit, 'VERSION = 1\n', 'utf-8');
      writeFileSync(pyApp, 'import json\nfrom py_pkg import VERSION\n', 'utf-8');

      // Extract specifiers sanity checks
      assert.deepEqual(
        extractImportSpecifiers('#include <iostream>\n#include "engine.h"', 'cpp'),
        ['engine.h']
      );

      const analysis = analyzeWorkspaceProject(root);
      assert.ok(analysis);

      const tsNode = analysis.nodes.find((n) => n.filePath === tsIndex);
      const goNode = analysis.nodes.find((n) => n.filePath === goMain);
      const rsNode = analysis.nodes.find((n) => n.filePath === rsMain);
      const cppNode = analysis.nodes.find((n) => n.filePath === cppMain);
      const pyNode = analysis.nodes.find((n) => n.filePath === pyApp);

      assert.deepEqual(tsNode?.imports, [tsHelper]);
      assert.deepEqual(goNode?.imports, [goAuth]);
      assert.deepEqual(goNode?.externalImports, ['fmt']);
      assert.deepEqual(rsNode?.imports, [rsCfg]);
      assert.deepEqual(cppNode?.imports, [cppHdr]);
      assert.deepEqual(pyNode?.imports, [pyInit]);
      assert.deepEqual(pyNode?.externalImports, ['json']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
