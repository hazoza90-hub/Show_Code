import * as monaco from 'monaco-editor';
import type { LiveSpotlightState } from './liveSpotlight';

export function applyMonacoLiveSpotlightDecorations(
  editor: monaco.editor.IStandaloneCodeEditor | null,
  collection: monaco.editor.IEditorDecorationsCollection | null,
  spotlight: LiveSpotlightState | null | undefined,
  options: {
    spotlightDimming: boolean;
    showDeletedGhosts: boolean;
    shouldScroll: boolean;
  }
): void {
  if (!editor || !collection) return;
  const model = editor.getModel();
  if (!model || !spotlight) {
    collection.clear();
    return;
  }

  const maxLine = Math.max(1, model.getLineCount());
  const focusLine = Math.max(1, Math.min(maxLine, spotlight.focusLine));
  const focusStart = Math.max(1, Math.min(maxLine, spotlight.focusStartLine));
  const focusEnd = Math.max(focusStart, Math.min(maxLine, spotlight.focusEndLine));

  if (options.shouldScroll) {
    editor.revealLineInCenter(focusLine, monaco.editor.ScrollType.Smooth);
  }

  const decorations: monaco.editor.IModelDeltaDecoration[] = [];

  if (options.spotlightDimming) {
    if (focusStart > 1) {
      decorations.push({
        range: new monaco.Range(
          1,
          1,
          focusStart - 1,
          model.getLineMaxColumn(focusStart - 1)
        ),
        options: {
          isWholeLine: true,
          inlineClassName: 'showcode-line-spotlight-dimmed',
        },
      });
    }
    if (focusEnd < maxLine) {
      decorations.push({
        range: new monaco.Range(
          focusEnd + 1,
          1,
          maxLine,
          model.getLineMaxColumn(maxLine)
        ),
        options: {
          isWholeLine: true,
          inlineClassName: 'showcode-line-spotlight-dimmed',
        },
      });
    }
  }

  decorations.push({
    range: new monaco.Range(focusLine, 1, focusLine, 1),
    options: {
      isWholeLine: true,
      className: 'showcode-live-cursor-line',
    },
  });

  for (const chg of spotlight.lineChanges) {
    const ln = Math.max(1, Math.min(maxLine, chg.lineNumber));
    const lineMaxCol = model.getLineMaxColumn(ln);

    if (chg.kind === 'added' || chg.addedRanges.length > 0) {
      decorations.push({
        range: new monaco.Range(ln, 1, ln, lineMaxCol),
        options: {
          isWholeLine: true,
          className: 'showcode-line-added',
        },
      });
    }

    for (const r of chg.addedRanges) {
      const sc = Math.max(1, Math.min(lineMaxCol, r.startCol));
      const ec = Math.max(sc, Math.min(lineMaxCol, r.endCol));
      if (ec > sc) {
        decorations.push({
          range: new monaco.Range(ln, sc, ln, ec),
          options: {
            inlineClassName: 'showcode-inline-added',
          },
        });
      }
    }

    if (options.showDeletedGhosts && chg.deletedGhost && chg.deletedGhost.text.length > 0) {
      if (chg.addedRanges.length === 0) {
        decorations.push({
          range: new monaco.Range(ln, 1, ln, lineMaxCol),
          options: {
            isWholeLine: true,
            className: 'showcode-line-removed',
          },
        });
      }
      const col = Math.max(1, Math.min(lineMaxCol, chg.deletedGhost.col));
      decorations.push({
        range: new monaco.Range(ln, col, ln, col),
        options: {
          before: {
            content: chg.deletedGhost.text,
            inlineClassName: 'showcode-inline-deleted-ghost',
          },
        },
      });
    }
  }

  if (options.showDeletedGhosts && spotlight.deletedLineGhosts.length > 0) {
    for (const dlg of spotlight.deletedLineGhosts) {
      const trimmed = dlg.text.trim();
      if (!trimmed) continue;
      if (dlg.afterLineNumber >= 1 && dlg.afterLineNumber <= maxLine) {
        const ln = dlg.afterLineNumber;
        const eol = model.getLineMaxColumn(ln);
        decorations.push({
          range: new monaco.Range(ln, 1, ln, eol),
          options: {
            isWholeLine: true,
            className: 'showcode-line-removed',
          },
        });
        decorations.push({
          range: new monaco.Range(ln, eol, ln, eol),
          options: {
            after: {
              content: `  ⌫ ${dlg.text}`,
              inlineClassName: 'showcode-inline-deleted-ghost',
            },
          },
        });
      } else if (maxLine >= 1) {
        decorations.push({
          range: new monaco.Range(1, 1, 1, 1),
          options: {
            before: {
              content: `⌫ ${dlg.text}  `,
              inlineClassName: 'showcode-inline-deleted-ghost',
            },
          },
        });
      }
    }
  }

  collection.set(decorations);
}
