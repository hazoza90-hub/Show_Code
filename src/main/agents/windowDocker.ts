import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import electron, { type BrowserWindow, type Rectangle } from 'electron';
import type { SessionAgentKind } from '../../shared/types/events.ts';
import type {
  DockSplitRequest,
  DockSplitState,
  DockableWindowInfo,
} from '../../shared/types/ipc.ts';

const EXCLUDED_PROCESSES = new Set([
  'textinputhost',
  'nvidia overlay',
  'cua-driver',
  'applicationframehost',
  'shellexperiencehost',
  'startmenuexperiencehost',
  'searchhost',
  'lockapp',
]);

export function classifyWindowAgent(
  processName: string,
  title: string
): SessionAgentKind | null {
  const proc = (processName || '').toLowerCase();
  const ttl = (title || '').toLowerCase();

  if (proc.includes('antigravity') || ttl.includes('antigravity')) {
    return 'antigravity';
  }
  if (proc === 'claude' || proc.startsWith('claude') || /\bclaude\b/.test(ttl)) {
    return 'claude-code';
  }
  if (proc.includes('codex') || /\bcodex\b/.test(ttl)) {
    return 'codex';
  }
  if (proc.includes('opencode') || /\bopencode\b/.test(ttl)) {
    return 'opencode';
  }
  if (proc.includes('hermes') || /\bhermes\b/.test(ttl)) {
    return 'hermes';
  }
  if (proc.includes('zadloop') || /\bzadloop\b/.test(ttl)) {
    return 'zadloop';
  }
  if (proc.includes('zcode') || /\bzcode\b/.test(ttl)) {
    return 'zcode';
  }
  if (
    proc === 'code' ||
    proc === 'code - insiders' ||
    ttl.endsWith('visual studio code') ||
    ttl.endsWith('visual studio code - insiders')
  ) {
    return 'vscode';
  }
  return null;
}

const PS_WIN32_BOOTSTRAP = `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

public struct DWMRECT {
    public int Left;
    public int Top;
    public int Right;
    public int Bottom;
}

public class ShowCodeWinDocker {
    private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern bool SetProcessDpiAwarenessContext(IntPtr value);

    [DllImport("user32.dll")]
    private static extern bool SetProcessDPIAware();

    [DllImport("user32.dll")]
    private static extern bool EnumWindows(EnumWindowsProc enumProc, IntPtr lParam);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll")]
    private static extern int GetWindowTextLength(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool IsWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool IsIconic(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool IsZoomed(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll")]
    private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

    [DllImport("user32.dll")]
    private static extern bool BringWindowToTop(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool GetWindowRect(IntPtr hWnd, out DWMRECT lpRect);

    [DllImport("dwmapi.dll")]
    private static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out DWMRECT pvAttribute, int cbAttribute);

    private static readonly IntPtr HWND_TOP = IntPtr.Zero;
    private static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
    private static readonly IntPtr HWND_NOTOPMOST = new IntPtr(-2);
    private const uint SWP_NOSIZE = 0x0001;
    private const uint SWP_NOMOVE = 0x0002;
    private const uint SWP_SHOWWINDOW = 0x0040;
    private const uint SWP_NOZORDER = 0x0004;
    private const int SW_MINIMIZE = 6;
    private const int SW_RESTORE = 9;
    private const int DWMWA_EXTENDED_FRAME_BOUNDS = 9;

    public static void InitDpi() {
        try {
            if (!SetProcessDpiAwarenessContext(new IntPtr(-4))) {
                SetProcessDPIAware();
            }
        } catch {
            try { SetProcessDPIAware(); } catch { }
        }
    }

    public static string ListTopWindows(int selfPid) {
        var rows = new List<string>();
        EnumWindows((hWnd, lParam) => {
            if (!IsWindowVisible(hWnd)) return true;
            int len = GetWindowTextLength(hWnd);
            if (len <= 0) return true;
            var sb = new StringBuilder(len + 1);
            GetWindowText(hWnd, sb, sb.Capacity);
            string title = sb.ToString().Trim();
            if (string.IsNullOrEmpty(title) || title == "Program Manager") return true;

            uint pid = 0;
            GetWindowThreadProcessId(hWnd, out pid);
            if ((int)pid == selfPid) return true;

            string procName = "";
            try { procName = Process.GetProcessById((int)pid).ProcessName; } catch { }
            if (string.IsNullOrEmpty(procName)) return true;

            string hwndStr = hWnd.ToInt64().ToString();
            string cleanProc = procName.Replace("\\"", "'").Replace("\\r", "").Replace("\\n", " ");
            string cleanTitle = title.Replace("\\"", "'").Replace("\\r", "").Replace("\\n", " ");
            rows.Add(hwndStr + "\\t" + pid + "\\t" + cleanProc + "\\t" + cleanTitle);
            return true;
        }, IntPtr.Zero);
        return string.Join("\\n", rows);
    }

    public static bool IsValid(long hwndVal) {
        return IsWindow(new IntPtr(hwndVal));
    }

    public static string PlaceWindow(long hwndVal, int x, int y, int w, int h, bool bringToFront) {
        var hWnd = new IntPtr(hwndVal);
        if (!IsWindow(hWnd)) return "0";

        if (IsIconic(hWnd) || IsZoomed(hWnd)) {
            ShowWindow(hWnd, SW_RESTORE);
        }

        int padLeft = 0, padTop = 0, padRight = 0, padBottom = 0;
        DWMRECT wr, dwm;
        if (GetWindowRect(hWnd, out wr) &&
            DwmGetWindowAttribute(hWnd, DWMWA_EXTENDED_FRAME_BOUNDS, out dwm, Marshal.SizeOf(typeof(DWMRECT))) == 0) {
            padLeft = Math.Max(0, Math.Min(20, dwm.Left - wr.Left));
            padTop = Math.Max(0, Math.Min(20, dwm.Top - wr.Top));
            padRight = Math.Max(0, Math.Min(20, wr.Right - dwm.Right));
            padBottom = Math.Max(0, Math.Min(20, wr.Bottom - dwm.Bottom));
        }

        bool moved;
        if (bringToFront) {
            moved = SetWindowPos(
                hWnd,
                HWND_TOPMOST,
                x - padLeft,
                y - padTop,
                w + padLeft + padRight,
                h + padTop + padBottom,
                SWP_SHOWWINDOW
            );
            if (!moved) return "0";
            SetWindowPos(
                hWnd,
                HWND_NOTOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW
            );
            BringWindowToTop(hWnd);
            SetForegroundWindow(hWnd);
        } else {
            moved = SetWindowPos(
                hWnd,
                HWND_TOP,
                x - padLeft,
                y - padTop,
                w + padLeft + padRight,
                h + padTop + padBottom,
                SWP_SHOWWINDOW | SWP_NOZORDER
            );
            if (!moved) return "0";
        }

        DWMRECT actual;
        if (DwmGetWindowAttribute(hWnd, DWMWA_EXTENDED_FRAME_BOUNDS, out actual, Marshal.SizeOf(typeof(DWMRECT))) == 0) {
            return "1," + actual.Left + "," + actual.Top + "," + actual.Right + "," + actual.Bottom;
        }
        if (GetWindowRect(hWnd, out actual)) {
            return "1," + (actual.Left + padLeft) + "," + (actual.Top + padTop) + "," + (actual.Right - padRight) + "," + (actual.Bottom - padBottom);
        }
        return "1," + x + "," + y + "," + (x + w) + "," + (y + h);
    }

    public static bool MinimizeWin(long hwndVal) {
        var hWnd = new IntPtr(hwndVal);
        if (!IsWindow(hWnd)) return false;
        return ShowWindow(hWnd, SW_MINIMIZE);
    }

    public static string GetDwmBounds(long hwndVal) {
        var hWnd = new IntPtr(hwndVal);
        if (!IsWindow(hWnd) || IsIconic(hWnd)) return "0";
        DWMRECT actual;
        if (DwmGetWindowAttribute(hWnd, DWMWA_EXTENDED_FRAME_BOUNDS, out actual, Marshal.SizeOf(typeof(DWMRECT))) == 0) {
            return "1," + actual.Left + "," + actual.Top + "," + actual.Right + "," + actual.Bottom;
        }
        if (GetWindowRect(hWnd, out actual)) {
            return "1," + actual.Left + "," + actual.Top + "," + actual.Right + "," + actual.Bottom;
        }
        return "0";
    }
}
"@
[ShowCodeWinDocker]::InitDpi()
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
while (($line = [Console]::In.ReadLine()) -ne $null) {
    $parts = $line -split "\\|", 2
    $reqId = $parts[0]
    $cmd = $parts[1]
    $out = ""
    try {
        if ($cmd -eq "LIST") {
            $out = [ShowCodeWinDocker]::ListTopWindows(${process.pid})
        } elseif ($cmd.StartsWith("PLACE_TOP ")) {
            $a = $cmd.Substring(10).Split(" ")
            $out = [ShowCodeWinDocker]::PlaceWindow([long]$a[0], [int]$a[1], [int]$a[2], [int]$a[3], [int]$a[4], $true)
        } elseif ($cmd.StartsWith("PLACE ")) {
            $a = $cmd.Substring(6).Split(" ")
            $out = [ShowCodeWinDocker]::PlaceWindow([long]$a[0], [int]$a[1], [int]$a[2], [int]$a[3], [int]$a[4], $false)
        } elseif ($cmd.StartsWith("MIN ")) {
            $ok = [ShowCodeWinDocker]::MinimizeWin([long]$cmd.Substring(4))
            $out = if ($ok) { "1" } else { "0" }
        } elseif ($cmd.StartsWith("VALID ")) {
            $ok = [ShowCodeWinDocker]::IsValid([long]$cmd.Substring(6))
            $out = if ($ok) { "1" } else { "0" }
        } elseif ($cmd.StartsWith("RECT ")) {
            $out = [ShowCodeWinDocker]::GetDwmBounds([long]$cmd.Substring(5))
        }
    } catch {
        $out = "ERR"
    }
    $b64 = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($out))
    [Console]::Out.WriteLine("$reqId|$b64")
    [Console]::Out.Flush()
}
`;

export class WindowDocker {
  private helper: ChildProcessWithoutNullStreams | null = null;
  private lineBuffer = '';
  private nextReqId = 1;
  private readonly pending = new Map<string, (val: string) => void>();

  private attachedWindow: DockableWindowInfo | null = null;
  private side: 'left' | 'right' = 'left';
  private ratioPercent = 35;
  private isVisible = false;
  private restoreSplitOnUnminimize = false;
  private savedMainBounds: Rectangle | null = null;
  private wasMainMaximized = true;
  private isApplyingBounds = false;
  private applyingBoundsTimer: NodeJS.Timeout | null = null;
  private resizeSyncTimer: NodeJS.Timeout | null = null;
  private agentMonitorTimer: NodeJS.Timeout | null = null;
  private agentMonitorBusy = false;
  private lastAgentDividerX: number | null = null;

  getState(): DockSplitState {
    return {
      attached: this.attachedWindow !== null,
      visible: this.isVisible && this.attachedWindow !== null,
      window: this.attachedWindow,
      side: this.side,
      ratioPercent: this.ratioPercent,
    };
  }

  private ensureHelper(): ChildProcessWithoutNullStreams | null {
    if (process.platform !== 'win32') return null;
    if (this.helper && !this.helper.killed && this.helper.exitCode === null) {
      return this.helper;
    }

    const proc = spawn(
      'powershell.exe',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', '-'],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }
    );

    proc.stdout.setEncoding('utf-8');
    proc.stdout.on('data', (chunk: string) => {
      this.lineBuffer += chunk;
      const lines = this.lineBuffer.split(/\r?\n/);
      this.lineBuffer = lines.pop() ?? '';
      for (const line of lines) {
        const sep = line.indexOf('|');
        if (sep <= 0) continue;
        const reqId = line.slice(0, sep);
        const b64 = line.slice(sep + 1);
        const resolve = this.pending.get(reqId);
        if (resolve) {
          this.pending.delete(reqId);
          try {
            resolve(Buffer.from(b64, 'base64').toString('utf-8'));
          } catch {
            resolve('');
          }
        }
      }
    });

    proc.on('close', () => {
      if (this.helper === proc) {
        this.helper = null;
      }
      for (const resolve of this.pending.values()) {
        resolve('');
      }
      this.pending.clear();
    });

    proc.stdin.write(PS_WIN32_BOOTSTRAP + '\n');
    this.helper = proc;
    return proc;
  }

  private runCmd(cmd: string): Promise<string> {
    const proc = this.ensureHelper();
    if (!proc) return Promise.resolve('');
    const reqId = `r${this.nextReqId++}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (this.pending.delete(reqId)) {
          resolve('');
        }
      }, 4500);
      this.pending.set(reqId, (val) => {
        clearTimeout(timer);
        resolve(val);
      });
      proc.stdin.write(`${reqId}|${cmd}\n`);
    });
  }

  async listWindows(): Promise<DockableWindowInfo[]> {
    const raw = await this.runCmd('LIST');
    if (!raw) return [];

    const results: DockableWindowInfo[] = [];
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      const [hwnd, pidStr, processName, title] = line.split('\t');
      if (!hwnd || !processName || !title) continue;
      if (EXCLUDED_PROCESSES.has(processName.toLowerCase())) continue;

      const agentKind = classifyWindowAgent(processName, title);
      results.push({
        hwnd,
        pid: Number(pidStr) || 0,
        processName,
        title,
        isAntigravity: agentKind === 'antigravity',
        agentKind,
      });
    }

    const rank = (w: DockableWindowInfo) => {
      if (w.agentKind === 'antigravity') return 0;
      if (w.agentKind === 'claude-code') return 1;
      if (w.agentKind === 'codex') return 2;
      return 3;
    };

    results.sort((a, b) => {
      const diff = rank(a) - rank(b);
      if (diff !== 0) return diff;
      return a.processName.localeCompare(b.processName);
    });
    return results;
  }

  private restoreMainWindow(mainWindow: BrowserWindow | null): void {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (this.wasMainMaximized) {
      mainWindow.maximize();
    } else if (this.savedMainBounds) {
      mainWindow.setBounds(this.savedMainBounds);
    }
  }

  private parsePlaceResult(raw: string): {
    ok: boolean;
    actualPx?: Rectangle;
  } {
    if (!raw || raw === '0' || raw === 'ERR') return { ok: false };
    const parts = raw.split(',');
    if (parts[0] !== '1') return { ok: false };
    if (parts.length !== 5) return { ok: true };
    const l = Number(parts[1]);
    const t = Number(parts[2]);
    const r = Number(parts[3]);
    const b = Number(parts[4]);
    if (!Number.isFinite(l) || !Number.isFinite(t) || !Number.isFinite(r) || !Number.isFinite(b)) {
      return { ok: true };
    }
    return {
      ok: true,
      actualPx: { x: l, y: t, width: Math.max(1, r - l), height: Math.max(1, b - t) },
    };
  }

  private lockApplyingBounds(): void {
    this.isApplyingBounds = true;
    if (this.applyingBoundsTimer) clearTimeout(this.applyingBoundsTimer);
    this.applyingBoundsTimer = setTimeout(() => {
      this.applyingBoundsTimer = null;
      this.isApplyingBounds = false;
    }, 160);
  }

  private async applySideBySideSplit(
    mainWindow: BrowserWindow | null,
    bringToFront = false
  ): Promise<boolean> {
    if (!this.attachedWindow || !mainWindow || mainWindow.isDestroyed()) return false;
    const screen = (electron as unknown as typeof import('electron')).screen;
    if (!screen) return false;

    const display = screen.getDisplayMatching(mainWindow.getBounds());
    const wa = display.workArea;

    const agentW = Math.max(
      400,
      Math.min(
        Math.round(wa.width * 0.6),
        Math.round((wa.width * this.ratioPercent) / 100)
      )
    );
    const showCodeW = Math.max(480, wa.width - agentW);

    const agentDip: Rectangle =
      this.side === 'left'
        ? { x: wa.x, y: wa.y, width: agentW, height: wa.height }
        : { x: wa.x + showCodeW, y: wa.y, width: agentW, height: wa.height };

    const showCodeDip: Rectangle =
      this.side === 'left'
        ? { x: wa.x + agentW, y: wa.y, width: showCodeW, height: wa.height }
        : { x: wa.x, y: wa.y, width: showCodeW, height: wa.height };

    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    }
    this.lockApplyingBounds();
    mainWindow.setBounds(showCodeDip);

    const pxRect = screen.dipToScreenRect(mainWindow, agentDip);
    const cmdPrefix = bringToFront ? 'PLACE_TOP' : 'PLACE';
    const raw = await this.runCmd(
      `${cmdPrefix} ${this.attachedWindow.hwnd} ${pxRect.x} ${pxRect.y} ${pxRect.width} ${pxRect.height}`
    );
    const parsed = this.parsePlaceResult(raw);
    if (!parsed.ok) {
      this.attachedWindow = null;
      this.isVisible = false;
      this.restoreMainWindow(mainWindow);
      return false;
    }

    if (parsed.actualPx && !mainWindow.isDestroyed()) {
      const actualDip = screen.screenToDipRect(mainWindow, parsed.actualPx);
      if (this.side === 'left') {
        const actualRight = actualDip.x + actualDip.width;
        this.lastAgentDividerX = actualRight;
        if (Math.abs(showCodeDip.x - actualRight) > 2 || showCodeDip.x < actualRight) {
          this.lockApplyingBounds();
          mainWindow.setBounds({
            x: actualRight,
            y: wa.y,
            width: Math.max(560, wa.x + wa.width - actualRight),
            height: wa.height,
          });
          this.ratioPercent = Math.round(((actualRight - wa.x) / wa.width) * 100);
        }
      } else {
        const actualLeft = actualDip.x;
        this.lastAgentDividerX = actualLeft;
        const curRight = showCodeDip.x + showCodeDip.width;
        if (Math.abs(curRight - actualLeft) > 2 || curRight > actualLeft) {
          this.lockApplyingBounds();
          mainWindow.setBounds({
            x: wa.x,
            y: wa.y,
            width: Math.max(560, actualLeft - wa.x),
            height: wa.height,
          });
          this.ratioPercent = Math.round(((wa.x + wa.width - actualLeft) / wa.width) * 100);
        }
      }
    }
    if (bringToFront && !mainWindow.isDestroyed()) {
      mainWindow.moveTop();
    }
    return true;
  }

  private stopAgentBoundsMonitor(): void {
    if (this.agentMonitorTimer) {
      clearInterval(this.agentMonitorTimer);
      this.agentMonitorTimer = null;
    }
    this.agentMonitorBusy = false;
    this.lastAgentDividerX = null;
  }

  private startAgentBoundsMonitor(mainWindow: BrowserWindow | null): void {
    this.stopAgentBoundsMonitor();
    if (!mainWindow || mainWindow.isDestroyed() || process.platform !== 'win32') {
      return;
    }

    this.agentMonitorTimer = setInterval(() => {
      if (
        this.agentMonitorBusy ||
        this.isApplyingBounds ||
        this.resizeSyncTimer !== null ||
        !this.attachedWindow ||
        !this.isVisible ||
        mainWindow.isDestroyed() ||
        mainWindow.isMinimized() ||
        mainWindow.isMaximized()
      ) {
        return;
      }

      const screen = (electron as unknown as typeof import('electron')).screen;
      if (!screen) return;

      this.agentMonitorBusy = true;
      const hwnd = this.attachedWindow.hwnd;
      void this.runCmd(`RECT ${hwnd}`)
        .then((raw) => {
          if (
            this.isApplyingBounds ||
            this.resizeSyncTimer !== null ||
            !this.attachedWindow ||
            this.attachedWindow.hwnd !== hwnd ||
            !this.isVisible ||
            mainWindow.isDestroyed() ||
            mainWindow.isMinimized() ||
            mainWindow.isMaximized()
          ) {
            return;
          }

          const parsed = this.parsePlaceResult(raw);
          if (!parsed.ok || !parsed.actualPx) return;

          const actualDip = screen.screenToDipRect(mainWindow, parsed.actualPx);
          if (actualDip.width < 120 || actualDip.height < 120) return;

          const curB = mainWindow.getBounds();
          const wa = screen.getDisplayMatching(curB).workArea;

          // Ignore if agent window was dragged onto another monitor
          if (
            actualDip.x + actualDip.width <= wa.x + 20 ||
            actualDip.x >= wa.x + wa.width - 20
          ) {
            return;
          }

          const rawDividerX =
            this.side === 'left' ? actualDip.x + actualDip.width : actualDip.x;

          if (this.lastAgentDividerX === null) {
            this.lastAgentDividerX = rawDividerX;
          }

          if (this.side === 'left') {
            const dividerMoved = Math.abs(rawDividerX - this.lastAgentDividerX) > 2;
            const overlapsShowCode = rawDividerX > curB.x + 2;
            if (!dividerMoved && !overlapsShowCode) return;

            const clampedDivider = Math.max(
              wa.x + 260,
              Math.min(wa.x + wa.width - 560, rawDividerX)
            );
            this.lastAgentDividerX = clampedDivider;

            if (rawDividerX > clampedDivider + 2) {
              const clampedPx = screen.dipToScreenRect(mainWindow, {
                x: wa.x,
                y: wa.y,
                width: clampedDivider - wa.x,
                height: wa.height,
              });
              void this.runCmd(
                `PLACE ${hwnd} ${clampedPx.x} ${clampedPx.y} ${clampedPx.width} ${clampedPx.height}`
              );
            }

            this.lockApplyingBounds();
            mainWindow.setBounds({
              x: clampedDivider,
              y: wa.y,
              width: Math.max(560, wa.x + wa.width - clampedDivider),
              height: wa.height,
            });
            this.ratioPercent = Math.round(((clampedDivider - wa.x) / wa.width) * 100);
          } else {
            const dividerMoved = Math.abs(rawDividerX - this.lastAgentDividerX) > 2;
            const curRight = curB.x + curB.width;
            const overlapsShowCode = rawDividerX < curRight - 2;
            if (!dividerMoved && !overlapsShowCode) return;

            const clampedDivider = Math.max(
              wa.x + 560,
              Math.min(wa.x + wa.width - 260, rawDividerX)
            );
            this.lastAgentDividerX = clampedDivider;

            if (rawDividerX < clampedDivider - 2) {
              const clampedPx = screen.dipToScreenRect(mainWindow, {
                x: clampedDivider,
                y: wa.y,
                width: wa.x + wa.width - clampedDivider,
                height: wa.height,
              });
              void this.runCmd(
                `PLACE ${hwnd} ${clampedPx.x} ${clampedPx.y} ${clampedPx.width} ${clampedPx.height}`
              );
            }

            this.lockApplyingBounds();
            mainWindow.setBounds({
              x: wa.x,
              y: wa.y,
              width: Math.max(560, clampedDivider - wa.x),
              height: wa.height,
            });
            this.ratioPercent = Math.round(
              ((wa.x + wa.width - clampedDivider) / wa.width) * 100
            );
          }
        })
        .finally(() => {
          this.agentMonitorBusy = false;
        });
    }, 120);
  }

  async setLiveRatio(
    ratioPercent: number,
    mainWindow: BrowserWindow | null
  ): Promise<void> {
    if (!this.attachedWindow || !this.isVisible) return;
    this.ratioPercent = Math.max(20, Math.min(62, ratioPercent));
    await this.applySideBySideSplit(mainWindow);
  }

  handleMainWindowResized(mainWindow: BrowserWindow | null): void {
    if (
      !this.attachedWindow ||
      !this.isVisible ||
      this.isApplyingBounds ||
      !mainWindow ||
      mainWindow.isDestroyed() ||
      mainWindow.isMinimized() ||
      mainWindow.isMaximized()
    ) {
      return;
    }
    if (this.resizeSyncTimer) clearTimeout(this.resizeSyncTimer);
    this.resizeSyncTimer = setTimeout(() => {
      this.resizeSyncTimer = null;
      if (
        !this.attachedWindow ||
        !this.isVisible ||
        this.isApplyingBounds ||
        mainWindow.isDestroyed() ||
        mainWindow.isMinimized() ||
        mainWindow.isMaximized()
      ) {
        return;
      }
      const screen = (electron as unknown as typeof import('electron')).screen;
      if (!screen) return;

      const b = mainWindow.getBounds();
      const wa = screen.getDisplayMatching(b).workArea;
      const agentDip: Rectangle | null =
        this.side === 'left'
          ? (() => {
              const agentW = b.x - wa.x;
              if (agentW < 80 || agentW > wa.width - 480) return null;
              return { x: wa.x, y: wa.y, width: agentW, height: wa.height };
            })()
          : (() => {
              const agentW = wa.x + wa.width - (b.x + b.width);
              if (agentW < 80 || agentW > wa.width - 480) return null;
              return { x: b.x + b.width, y: wa.y, width: agentW, height: wa.height };
            })();

      if (!agentDip) return;
      const pxRect = screen.dipToScreenRect(mainWindow, agentDip);
      void this.runCmd(
        `PLACE ${this.attachedWindow.hwnd} ${pxRect.x} ${pxRect.y} ${pxRect.width} ${pxRect.height}`
      ).then((raw) => {
        const parsed = this.parsePlaceResult(raw);
        if (!parsed.ok || !parsed.actualPx || mainWindow.isDestroyed()) return;
        const actualDip = screen.screenToDipRect(mainWindow, parsed.actualPx);
        const curB = mainWindow.getBounds();

        if (this.side === 'left') {
          const actualRight = actualDip.x + actualDip.width;
          this.lastAgentDividerX = actualRight;
          if (curB.x < actualRight || Math.abs(curB.x - actualRight) > 2) {
            this.lockApplyingBounds();
            mainWindow.setBounds({
              x: actualRight,
              y: wa.y,
              width: Math.max(560, wa.x + wa.width - actualRight),
              height: wa.height,
            });
          }
          this.ratioPercent = Math.round(((actualRight - wa.x) / wa.width) * 100);
        } else {
          const actualLeft = actualDip.x;
          this.lastAgentDividerX = actualLeft;
          const curRight = curB.x + curB.width;
          if (curRight > actualLeft || Math.abs(curRight - actualLeft) > 2) {
            this.lockApplyingBounds();
            mainWindow.setBounds({
              x: wa.x,
              y: wa.y,
              width: Math.max(560, actualLeft - wa.x),
              height: wa.height,
            });
          }
          this.ratioPercent = Math.round(((wa.x + wa.width - actualLeft) / wa.width) * 100);
        }
      });
    }, 24);
  }

  async attach(
    req: DockSplitRequest,
    mainWindow: BrowserWindow | null
  ): Promise<DockSplitState> {
    const valid = await this.runCmd(`VALID ${req.hwnd}`);
    if (valid !== '1') {
      return this.getState();
    }

    if (!this.attachedWindow && mainWindow && !mainWindow.isDestroyed()) {
      this.wasMainMaximized = mainWindow.isMaximized();
      this.savedMainBounds = mainWindow.getBounds();
    }

    const wins = await this.listWindows();
    const matched = wins.find((w) => w.hwnd === req.hwnd) ?? {
      hwnd: req.hwnd,
      pid: 0,
      processName: 'Window',
      title: 'Agent Window',
      isAntigravity: false,
      agentKind: null,
    };

    this.stopAgentBoundsMonitor();
    this.lastAgentDividerX = null;
    this.attachedWindow = matched;
    this.side = req.side;
    this.ratioPercent = req.ratioPercent;
    this.isVisible = true;
    const ok = await this.applySideBySideSplit(mainWindow, true);
    if (ok) {
      this.startAgentBoundsMonitor(mainWindow);
    }
    return this.getState();
  }

  async updateLayout(
    side: 'left' | 'right',
    ratioPercent: number,
    mainWindow: BrowserWindow | null
  ): Promise<DockSplitState> {
    this.side = side;
    this.ratioPercent = ratioPercent;
    if (this.attachedWindow && this.isVisible) {
      const ok = await this.applySideBySideSplit(mainWindow);
      if (ok) {
        this.startAgentBoundsMonitor(mainWindow);
      }
    }
    return this.getState();
  }

  async handleMainWindowMinimized(): Promise<void> {
    if (!this.attachedWindow || !this.isVisible) {
      this.restoreSplitOnUnminimize = false;
      return;
    }
    this.restoreSplitOnUnminimize = true;
    this.stopAgentBoundsMonitor();
    this.isVisible = false;
    await this.runCmd(`MIN ${this.attachedWindow.hwnd}`);
  }

  async handleMainWindowRestored(mainWindow: BrowserWindow | null): Promise<void> {
    if (!this.restoreSplitOnUnminimize || !this.attachedWindow) {
      this.restoreSplitOnUnminimize = false;
      return;
    }
    this.restoreSplitOnUnminimize = false;
    await this.setVisible(true, mainWindow);
  }

  async setVisible(
    visible: boolean,
    mainWindow: BrowserWindow | null
  ): Promise<DockSplitState> {
    if (!this.attachedWindow) {
      this.isVisible = false;
      this.restoreSplitOnUnminimize = false;
      this.stopAgentBoundsMonitor();
      return this.getState();
    }
    if (visible === this.isVisible) {
      return this.getState();
    }

    this.isVisible = visible;
    if (!visible) {
      this.restoreSplitOnUnminimize = false;
      this.stopAgentBoundsMonitor();
      await this.runCmd(`MIN ${this.attachedWindow.hwnd}`);
      this.restoreMainWindow(mainWindow);
    } else {
      if (mainWindow && !mainWindow.isDestroyed()) {
        this.wasMainMaximized = mainWindow.isMaximized();
        if (!this.wasMainMaximized) {
          this.savedMainBounds = mainWindow.getBounds();
        }
      }
      const ok = await this.applySideBySideSplit(mainWindow, true);
      if (ok) {
        this.startAgentBoundsMonitor(mainWindow);
      }
    }
    return this.getState();
  }

  async detach(mainWindow: BrowserWindow | null): Promise<DockSplitState> {
    const wasAttachedAndVisible = this.attachedWindow !== null && this.isVisible;
    this.stopAgentBoundsMonitor();
    this.attachedWindow = null;
    this.isVisible = false;
    this.restoreSplitOnUnminimize = false;
    if (wasAttachedAndVisible) {
      this.restoreMainWindow(mainWindow);
    }
    return this.getState();
  }

  dispose(): void {
    this.stopAgentBoundsMonitor();
    if (this.applyingBoundsTimer) {
      clearTimeout(this.applyingBoundsTimer);
      this.applyingBoundsTimer = null;
    }
    if (this.resizeSyncTimer) {
      clearTimeout(this.resizeSyncTimer);
      this.resizeSyncTimer = null;
    }
    this.isApplyingBounds = false;
    this.attachedWindow = null;
    this.isVisible = false;
    this.restoreSplitOnUnminimize = false;
    try {
      this.helper?.stdin.end();
      this.helper?.kill();
    } catch {
      // Ignore cleanup failures
    }
    this.helper = null;
  }
}

export const windowDocker = new WindowDocker();
