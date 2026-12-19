import * as monaco from 'monaco-editor';
import type { AppSettings } from '../../../shared/types/settings';
import type { TabAnimationJob } from '../store/useAppStore';
import { computeLineEdits } from './diffEngine';
import { maskCodeSecrets } from './privacyMask';
import { playKeyClick } from './soundEngine';
import {
  calculateTypingRate,
  SCRAMBLE_GLYPHS,
  type TypingRateParams,
  type TypingRateResult,
} from './typingRate';

export {
  calculateTypingRate,
  SCRAMBLE_GLYPHS,
  type TypingRateParams,
  type TypingRateResult,
};

interface CancelToken {
  cancelled: boolean;
}

function normalizeNewlines(text: string): string {
  return text.includes('\r') ? text.replace(/\r\n/g, '\n') : text;
}

function sleep(ms: number, token: CancelToken): Promise<void> {
  if (ms <= 0 || token.cancelled) return Promise.resolve();
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function nextFrame(token: CancelToken): Promise<number> {
  if (token.cancelled) return Promise.resolve(performance.now());
  return new Promise((resolve) => {
    requestAnimationFrame((ts) => resolve(ts));
  });
}

function randomScrambleString(len: number): string {
  let out = '';
  for (let i = 0; i < len; i += 1) {
    out += SCRAMBLE_GLYPHS[Math.floor(Math.random() * SCRAMBLE_GLYPHS.length)];
  }
  return out;
}

export interface TypingPresencePoint {
  line: number;
  col: number;
  activity: 'typing' | 'reading';
}

/**
 * 60fps incremental animation controller operating directly on Monaco's ITextModel
 * via `model.applyEdits` and `createDecorationsCollection`.
 */
export class MonacoTypingController {
  private editor: monaco.editor.IStandaloneCodeEditor | null = null;
  private cursorDecorations: monaco.editor.IEditorDecorationsCollection | null = null;
  private editDecorations: monaco.editor.IEditorDecorationsCollection | null = null;
  private readDecorations: monaco.editor.IEditorDecorationsCollection | null = null;
  private dimDecorations: monaco.editor.IEditorDecorationsCollection | null = null;
  private activeToken: CancelToken | null = null;
  private fadeTimer: ReturnType<typeof setTimeout> | null = null;
  private presenceListener: ((point: TypingPresencePoint | null) => void) | null = null;

  setPresenceListener(listener: ((point: TypingPresencePoint | null) => void) | null): void {
    this.presenceListener = listener;
  }

  attach(editor: monaco.editor.IStandaloneCodeEditor): void {
    this.editor = editor;
    this.cursorDecorations = editor.createDecorationsCollection([]);
    this.editDecorations = editor.createDecorationsCollection([]);
    this.readDecorations = editor.createDecorationsCollection([]);
    this.dimDecorations = editor.createDecorationsCollection([]);
  }

  detach(): void {
    this.cancel();
    this.presenceListener?.(null);
    this.presenceListener = null;
    this.editor = null;
    this.cursorDecorations = null;
    this.editDecorations = null;
    this.readDecorations = null;
    this.dimDecorations = null;
  }

  cancel(): void {
    if (this.activeToken) {
      this.activeToken.cancelled = true;
      this.activeToken = null;
    }
    if (this.fadeTimer) {
      clearTimeout(this.fadeTimer);
      this.fadeTimer = null;
    }
    this.clearTransientDecorations();
  }

  clearTransientDecorations(): void {
    this.cursorDecorations?.clear();
    this.readDecorations?.clear();
    this.dimDecorations?.clear();
    this.presenceListener?.(null);
  }

  clearAllDecorations(): void {
    this.cursorDecorations?.clear();
    this.editDecorations?.clear();
    this.readDecorations?.clear();
    this.dimDecorations?.clear();
  }

  async runJob(
    job: TabAnimationJob,
    queuedRemaining: number,
    getSettings: () => AppSettings,
    isFollowEnabled: () => boolean
  ): Promise<string | undefined> {
    if (!this.editor) return undefined;
    const model = this.editor.getModel();
    if (!model) return undefined;

    this.cancel();
    const token: CancelToken = { cancelled: false };
    this.activeToken = token;

    switch (job.kind) {
      case 'read-scan': {
        await this.animateReadScan(
          model,
          job.lineStart,
          job.lineEnd,
          getSettings,
          isFollowEnabled,
          token
        );
        return model.getValue();
      }
      case 'stream-open': {
        await this.animateStreamOpen(
          model,
          job.targetContent,
          queuedRemaining,
          getSettings,
          isFollowEnabled,
          token
        );
        return model.getValue();
      }
      case 'create-type': {
        await this.animateCreateType(
          model,
          job.targetContent,
          queuedRemaining,
          getSettings,
          isFollowEnabled,
          token
        );
        return model.getValue();
      }
      case 'edit-diff': {
        await this.animateEditDiff(
          model,
          job.oldContent,
          job.newContent,
          queuedRemaining,
          getSettings,
          isFollowEnabled,
          token
        );
        return model.getValue();
      }
    }
  }

  private setCursorDecoration(
    line: number,
    col: number,
    scrambleText?: string
  ): void {
    if (!this.cursorDecorations || !this.editor) return;
    const model = this.editor.getModel();
    if (!model) return;

    const safeLine = Math.min(Math.max(1, line), model.getLineCount());
    const safeCol = Math.min(Math.max(1, col), model.getLineMaxColumn(safeLine));

    const items: monaco.editor.IModelDeltaDecoration[] = [
      {
        range: new monaco.Range(safeLine, safeCol, safeLine, safeCol),
        options: {
          after: {
            content: scrambleText ?? '\u200B',
            inlineClassName: scrambleText
              ? 'showcode-matrix-head'
              : 'showcode-ai-caret',
          },
          stickiness:
            monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
        },
      },
    ];

    this.cursorDecorations.set(items);
    this.presenceListener?.({ line: safeLine, col: safeCol, activity: 'typing' });
  }

  private highlightLines(
    startLine: number,
    endLine: number,
    kind: 'added' | 'removed',
    model: monaco.editor.ITextModel
  ): void {
    if (!this.editDecorations) return;
    const total = model.getLineCount();
    const s = Math.min(Math.max(1, startLine), total);
    const e = Math.min(Math.max(s, endLine), total);

    const options: monaco.editor.IModelDecorationOptions =
      kind === 'removed'
        ? {
            isWholeLine: true,
            className: 'showcode-line-removed',
            inlineClassName: 'showcode-text-removed',
          }
        : {
            isWholeLine: true,
            className: 'showcode-line-added',
          };

    this.editDecorations.set([
      {
        range: new monaco.Range(s, 1, e, model.getLineMaxColumn(e)),
        options,
      },
    ]);
  }

  private applyFocusDimming(
    model: monaco.editor.ITextModel,
    focusStart: number,
    focusEnd: number,
    enabled: boolean
  ): void {
    if (!this.dimDecorations) return;
    if (!enabled) {
      this.dimDecorations.clear();
      return;
    }
    const total = model.getLineCount();
    const safeStart = Math.max(1, focusStart - 2);
    const safeEnd = Math.min(total, focusEnd + 2);
    const decorations: monaco.editor.IModelDeltaDecoration[] = [];

    if (safeStart > 1) {
      decorations.push({
        range: new monaco.Range(1, 1, safeStart - 1, model.getLineMaxColumn(safeStart - 1)),
        options: { isWholeLine: true, className: 'showcode-line-dimmed' },
      });
    }
    if (safeEnd < total) {
      decorations.push({
        range: new monaco.Range(safeEnd + 1, 1, total, model.getLineMaxColumn(total)),
        options: { isWholeLine: true, className: 'showcode-line-dimmed' },
      });
    }
    this.dimDecorations.set(decorations);
  }

  private scheduleFadeEditHighlights(delayMs = 1400): void {
    if (this.fadeTimer) clearTimeout(this.fadeTimer);
    this.fadeTimer = setTimeout(() => {
      this.editDecorations?.clear();
      this.dimDecorations?.clear();
    }, delayMs);
  }

  private revealIfFollowing(line: number, isFollowEnabled: () => boolean): void {
    if (!this.editor || !isFollowEnabled()) return;
    this.editor.revealLineInCenterIfOutsideViewport(
      Math.max(1, line),
      monaco.editor.ScrollType.Smooth
    );
  }

  private async animateReadScan(
    model: monaco.editor.ITextModel,
    rawStart: number,
    rawEnd: number,
    getSettings: () => AppSettings,
    isFollowEnabled: () => boolean,
    token: CancelToken
  ): Promise<void> {
    const total = model.getLineCount();
    const startLine = Math.min(Math.max(1, rawStart), total);
    const endLine = Math.min(Math.max(startLine, rawEnd), total);
    this.revealIfFollowing(startLine, isFollowEnabled);

    const settings = getSettings();
    this.applyFocusDimming(model, startLine, endLine, settings.studio.focusDimming);
    if (settings.animationSpeed === 0) {
      this.readDecorations?.set([
        {
          range: new monaco.Range(startLine, 1, endLine, model.getLineMaxColumn(endLine)),
          options: { isWholeLine: true, className: 'showcode-read-range-bg' },
        },
      ]);
      await sleep(300, token);
      this.readDecorations?.clear();
      this.dimDecorations?.clear();
      return;
    }

    const span = Math.max(1, endLine - startLine + 1);
    const totalMs = Math.min(
      1600,
      Math.max(450, span * (settings.hackerMode.enabled ? 45 : 95))
    ) / Math.max(0.5, settings.animationSpeed);

    const started = performance.now();
    while (!token.cancelled) {
      const elapsed = performance.now() - started;
      const progress = Math.min(1, elapsed / totalMs);
      const currentLine = Math.min(
        endLine,
        startLine + Math.floor(progress * (span - 0.001))
      );

      this.readDecorations?.set([
        {
          range: new monaco.Range(startLine, 1, endLine, model.getLineMaxColumn(endLine)),
          options: { isWholeLine: true, className: 'showcode-read-range-bg' },
        },
        {
          range: new monaco.Range(
            currentLine,
            1,
            currentLine,
            model.getLineMaxColumn(currentLine)
          ),
          options: { isWholeLine: true, className: 'showcode-read-scan-line' },
        },
      ]);
      this.revealIfFollowing(currentLine, isFollowEnabled);
      this.presenceListener?.({ line: currentLine, col: 1, activity: 'reading' });

      if (progress >= 1) break;
      await nextFrame(token);
    }

    await sleep(240, token);
    if (!token.cancelled) {
      this.readDecorations?.clear();
      this.dimDecorations?.clear();
      this.presenceListener?.(null);
    }
  }

  private async animateStreamOpen(
    model: monaco.editor.ITextModel,
    targetContent: string,
    queuedRemaining: number,
    getSettings: () => AppSettings,
    isFollowEnabled: () => boolean,
    token: CancelToken
  ): Promise<void> {
    const settings = getSettings();
    const normalized = normalizeNewlines(
      maskCodeSecrets(targetContent, settings.studio.privacyMasking)
    );
    if (settings.animationSpeed === 0 || normalized.length === 0) {
      model.setValue(normalized);
      return;
    }

    model.setValue('');
    const lines = normalized.split('\n');
    const budgetMs = settings.hackerMode.enabled ? 950 : 1500;
    const totalMs = budgetMs / Math.max(0.5, settings.animationSpeed) / (1 + queuedRemaining * 0.4);
    const started = performance.now();
    let writtenLines = 0;

    while (!token.cancelled && writtenLines < lines.length) {
      const elapsed = performance.now() - started;
      const progress = Math.min(1, elapsed / totalMs);
      const targetLineIdx = Math.min(
        lines.length,
        Math.max(writtenLines + 1, Math.ceil(progress * lines.length))
      );

      const chunkLines = lines.slice(writtenLines, targetLineIdx);
      const prefix = writtenLines > 0 ? '\n' : '';
      const lastLine = model.getLineCount();
      const lastCol = model.getLineMaxColumn(lastLine);

      model.applyEdits([
        {
          range: new monaco.Range(lastLine, lastCol, lastLine, lastCol),
          text: prefix + chunkLines.join('\n'),
        },
      ]);

      writtenLines = targetLineIdx;
      const activeLine = model.getLineCount();
      this.setCursorDecoration(activeLine, model.getLineMaxColumn(activeLine));
      this.revealIfFollowing(activeLine, isFollowEnabled);

      if (writtenLines >= lines.length) break;
      await nextFrame(token);
    }

    if (!token.cancelled) {
      this.cursorDecorations?.clear();
      if (model.getValue() !== normalized) {
        model.setValue(normalized);
      }
    }
  }

  private async animateCreateType(
    model: monaco.editor.ITextModel,
    targetContent: string,
    queuedRemaining: number,
    getSettings: () => AppSettings,
    isFollowEnabled: () => boolean,
    token: CancelToken
  ): Promise<void> {
    const settings = getSettings();
    const normalized = normalizeNewlines(
      maskCodeSecrets(targetContent, settings.studio.privacyMasking)
    );

    if (settings.animationSpeed === 0 || normalized.length === 0) {
      model.setValue(normalized);
      return;
    }

    model.setValue('');
    await this.typeTextAt(
      model,
      1,
      1,
      normalized,
      queuedRemaining,
      getSettings,
      isFollowEnabled,
      token,
      1
    );

    if (!token.cancelled) {
      this.cursorDecorations?.clear();
      if (model.getValue() !== normalized) {
        model.setValue(normalized);
      }
      this.scheduleFadeEditHighlights(1200);
    }
  }

  private async animateEditDiff(
    model: monaco.editor.ITextModel,
    oldContent: string,
    newContent: string,
    queuedRemaining: number,
    getSettings: () => AppSettings,
    isFollowEnabled: () => boolean,
    token: CancelToken
  ): Promise<void> {
    const settings = getSettings();
    const normOld = normalizeNewlines(
      maskCodeSecrets(oldContent, settings.studio.privacyMasking)
    );
    const normNew = normalizeNewlines(
      maskCodeSecrets(newContent, settings.studio.privacyMasking)
    );

    if (settings.animationSpeed === 0) {
      model.setValue(normNew);
      return;
    }

    if (model.getValue() !== normOld) {
      model.setValue(normOld);
    }

    const ops = computeLineEdits(normOld, normNew);
    if (ops.length === 0) return;

    let lineDelta = 0;

    for (const op of ops) {
      if (token.cancelled) return;

      const currentStartLine = Math.max(1, op.startLine + lineDelta);
      this.revealIfFollowing(currentStartLine, isFollowEnabled);

      const style = getSettings().editReplaceStyle;
      const hackerOn = getSettings().hackerMode.enabled;
      const removedCount = op.removedLines.length;
      const addedCount = op.addedLines.length;

      if (style === 'inline-diff-then-fade' && removedCount > 0 && addedCount > 0) {
        this.highlightLines(
          currentStartLine,
          currentStartLine + removedCount - 1,
          'removed',
          model
        );
        const insertLine = currentStartLine + removedCount;
        this.prepareEmptyLineAt(model, insertLine);
        await this.typeTextAt(
          model,
          insertLine,
          1,
          op.addedLines.join('\n'),
          queuedRemaining,
          getSettings,
          isFollowEnabled,
          token,
          insertLine
        );
        if (token.cancelled) return;
        this.cursorDecorations?.clear();

        await sleep(hackerOn ? 500 : 1100, token);
        if (token.cancelled) return;

        this.deleteLinesRange(model, currentStartLine, removedCount);
      } else {
        if (removedCount > 0) {
          if (style === 'strike-then-type' || style === 'inline-diff-then-fade') {
            this.highlightLines(
              currentStartLine,
              currentStartLine + removedCount - 1,
              'removed',
              model
            );
            await sleep(hackerOn ? 110 : 280, token);
            if (token.cancelled) return;
          }
          this.deleteLinesRange(model, currentStartLine, removedCount);
          this.editDecorations?.clear();
        }

        if (addedCount > 0) {
          this.prepareEmptyLineAt(model, currentStartLine);
          await this.typeTextAt(
            model,
            currentStartLine,
            1,
            op.addedLines.join('\n'),
            queuedRemaining,
            getSettings,
            isFollowEnabled,
            token,
            currentStartLine
          );
          if (token.cancelled) return;
        }
      }

      lineDelta += addedCount - removedCount;
    }

    if (!token.cancelled) {
      this.cursorDecorations?.clear();
      if (model.getValue() !== normNew) {
        model.setValue(normNew);
      }
      this.scheduleFadeEditHighlights(1400);
    }
  }

  private prepareEmptyLineAt(
    model: monaco.editor.ITextModel,
    targetLine: number
  ): void {
    const lineCount = model.getLineCount();
    if (lineCount === 1 && model.getValueLength() === 0) {
      return;
    }
    if (targetLine <= lineCount) {
      model.applyEdits([
        {
          range: new monaco.Range(targetLine, 1, targetLine, 1),
          text: '\n',
        },
      ]);
    } else {
      const lastCol = model.getLineMaxColumn(lineCount);
      model.applyEdits([
        {
          range: new monaco.Range(lineCount, lastCol, lineCount, lastCol),
          text: '\n',
        },
      ]);
    }
  }

  private deleteLinesRange(
    model: monaco.editor.ITextModel,
    startLine: number,
    count: number
  ): void {
    if (count <= 0) return;
    const total = model.getLineCount();
    const s = Math.min(Math.max(1, startLine), total);
    const e = Math.min(s + count - 1, total);

    if (e < total) {
      model.applyEdits([
        {
          range: new monaco.Range(s, 1, e + 1, 1),
          text: '',
        },
      ]);
    } else if (s > 1) {
      const prevMaxCol = model.getLineMaxColumn(s - 1);
      const endMaxCol = model.getLineMaxColumn(e);
      model.applyEdits([
        {
          range: new monaco.Range(s - 1, prevMaxCol, e, endMaxCol),
          text: '',
        },
      ]);
    } else {
      model.applyEdits([
        {
          range: new monaco.Range(1, 1, total, model.getLineMaxColumn(total)),
          text: '',
        },
      ]);
    }
  }

  private async typeTextAt(
    model: monaco.editor.ITextModel,
    startLine: number,
    startCol: number,
    text: string,
    queuedRemaining: number,
    getSettings: () => AppSettings,
    isFollowEnabled: () => boolean,
    token: CancelToken,
    highlightAnchorLine: number
  ): Promise<void> {
    if (text.length === 0) return;

    let cursorLine = startLine;
    let cursorCol = startCol;
    let offset = 0;
    let carryChars = 0;
    let lastTs = await nextFrame(token);

    while (!token.cancelled && offset < text.length) {
      const now = await nextFrame(token);
      if (token.cancelled) return;

      const dtSec = Math.min(0.06, Math.max(0.008, (now - lastTs) / 1000));
      lastTs = now;

      const settings = getSettings();
      const rate = calculateTypingRate({
        totalChars: text.length,
        queuedJobs: queuedRemaining,
        animationSpeed: settings.animationSpeed,
        speedStrategy: settings.speedStrategy,
        hackerEnabled: settings.hackerMode.enabled,
      });

      if (rate.instant) {
        const rest = text.slice(offset);
        model.applyEdits([
          {
            range: new monaco.Range(cursorLine, cursorCol, cursorLine, cursorCol),
            text: rest,
          },
        ]);
        offset = text.length;
        break;
      }

      // Slight organic rhythmic modulation in Hacker Mode for movie-hacker cadence
      const cadenceJitter = settings.hackerMode.enabled
        ? 0.85 + Math.random() * 0.35
        : 1;
      carryChars += rate.charsPerSecond * cadenceJitter * dtSec;
      const charsToEmit = Math.max(1, Math.floor(carryChars));
      carryChars = Math.max(0, carryChars - charsToEmit);

      const nextOffset = Math.min(text.length, offset + charsToEmit);
      const chunk = text.slice(offset, nextOffset);
      offset = nextOffset;

      model.applyEdits([
        {
          range: new monaco.Range(cursorLine, cursorCol, cursorLine, cursorCol),
          text: chunk,
        },
      ]);

      // Advance tracked cursor coordinates accurately
      const parts = chunk.split('\n');
      if (parts.length > 1) {
        cursorLine += parts.length - 1;
        cursorCol = parts[parts.length - 1].length + 1;
      } else {
        cursorCol += chunk.length;
      }

      const scramble =
        settings.hackerMode.enabled &&
        settings.hackerMode.matrixScramble &&
        offset < text.length
          ? randomScrambleString(2)
          : undefined;

      this.setCursorDecoration(cursorLine, cursorCol, scramble);
      this.highlightLines(highlightAnchorLine, cursorLine, 'added', model);
      this.applyFocusDimming(
        model,
        highlightAnchorLine,
        cursorLine,
        settings.studio.focusDimming
      );
      if (settings.audio.enabled) {
        playKeyClick(settings.audio.volume, settings.hackerMode.enabled);
      }
      this.revealIfFollowing(cursorLine, isFollowEnabled);
    }
  }
}
