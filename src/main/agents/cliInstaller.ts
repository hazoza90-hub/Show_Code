import { spawn, type ChildProcess } from 'node:child_process';
import { homedir } from 'node:os';
import type { CliAgentId, CliInstallStreamEvent } from '../../shared/types/ipc.ts';
import { invalidateCliToolsCache } from './conptyManager.ts';

/**
 * Removes ANSI CSI/OSC control sequences so streamed installer logs remain legible plain text.
 */
export function stripAnsiCodes(input: string): string {
  return input
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/\r/g, '\n');
}

/**
 * Adds `--loglevel=info` for npm install commands so progress streams visibly instead of staying silent.
 */
export function prepareInAppInstallCommand(command: string): string {
  const clean = command.trim();
  if (/^npm\s+install\b/i.test(clean) && !/--loglevel\b/i.test(clean)) {
    return `${clean} --loglevel=info`;
  }
  return clean;
}

/**
 * Encodes a self-contained PowerShell script as UTF-16LE Base64 for launching in an external console window.
 */
export function buildExternalInstallerEncodedCommand(
  agent: CliAgentId,
  command: string
): string {
  const clean = command.trim();
  const safeLabel = agent.toUpperCase();
  const script = [
    `$ErrorActionPreference = 'Continue'`,
    `Write-Host '=== ShowCode CLI Installer (${safeLabel}) ===' -ForegroundColor Cyan`,
    `Write-Host ('$ ' + @'\n${clean}\n'@) -ForegroundColor Green`,
    `Write-Host ''`,
    clean,
    `$ec = if ($null -ne $LASTEXITCODE) { $LASTEXITCODE } else { 0 }`,
    `Write-Host ''`,
    `Write-Host ("Finished with exit code: " + $ec) -ForegroundColor Yellow`,
    `Write-Host 'Return to ShowCode and click Re-check or Restart ShowCode.' -ForegroundColor Gray`,
  ].join('\n');
  return Buffer.from(script, 'utf16le').toString('base64');
}

function killProcessTree(proc: ChildProcess): void {
  const pid = proc.pid;
  if (process.platform === 'win32' && pid) {
    try {
      spawn('taskkill', ['/pid', String(pid), '/t', '/f'], {
        windowsHide: true,
        stdio: 'ignore',
      });
    } catch {
      // Fallback below
    }
  }
  try {
    proc.kill();
  } catch {
    // Ignore already exited processes
  }
}

class CliInstaller {
  private readonly active = new Map<CliAgentId, ChildProcess>();
  private readonly listeners = new Set<(event: CliInstallStreamEvent) => void>();

  onEvent(cb: (event: CliInstallStreamEvent) => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  private emit(evt: CliInstallStreamEvent): void {
    for (const cb of this.listeners) {
      cb(evt);
    }
  }

  startInstall(agent: CliAgentId, rawCommand: string): void {
    this.cancelInstall(agent, false);

    const effectiveCommand = prepareInAppInstallCommand(rawCommand);
    if (!effectiveCommand) {
      this.emit({
        agent,
        kind: 'stderr',
        text: 'No install command provided.',
      });
      this.emit({ agent, kind: 'done', exitCode: 1 });
      return;
    }

    this.emit({
      agent,
      kind: 'status',
      text: `$ ${effectiveCommand}`,
    });

    const isWin = process.platform === 'win32';
    const cmdBin = isWin ? 'powershell.exe' : 'sh';
    const args = isWin
      ? [
          '-NoLogo',
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `& { $ProgressPreference = 'Continue'; ${effectiveCommand}; if ($null -ne $LASTEXITCODE) { exit $LASTEXITCODE } }`,
        ]
      : ['-c', effectiveCommand];

    let proc: ChildProcess;
    try {
      proc = spawn(cmdBin, args, {
        cwd: homedir(),
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      this.emit({
        agent,
        kind: 'stderr',
        text: err instanceof Error ? err.message : String(err),
      });
      this.emit({ agent, kind: 'done', exitCode: 1 });
      return;
    }

    this.active.set(agent, proc);

    const forwardChunk = (kind: 'stdout' | 'stderr', rawChunk: string) => {
      if (this.active.get(agent) !== proc) return;
      const clean = stripAnsiCodes(rawChunk);
      if (clean.trim().length > 0) {
        this.emit({ agent, kind, text: clean });
      }
    };

    proc.stdout?.setEncoding('utf-8');
    proc.stdout?.on('data', (chunk: string) => forwardChunk('stdout', chunk));

    proc.stderr?.setEncoding('utf-8');
    proc.stderr?.on('data', (chunk: string) => forwardChunk('stderr', chunk));

    proc.on('close', (code) => {
      if (this.active.get(agent) !== proc) return;
      this.active.delete(agent);
      invalidateCliToolsCache();
      this.emit({
        agent,
        kind: 'done',
        exitCode: code ?? 0,
      });
    });

    proc.on('error', (err) => {
      if (this.active.get(agent) !== proc) return;
      this.active.delete(agent);
      this.emit({
        agent,
        kind: 'stderr',
        text: err.message,
      });
      this.emit({
        agent,
        kind: 'done',
        exitCode: 1,
      });
    });
  }

  cancelInstall(agent: CliAgentId, emitCancelled = true): void {
    const proc = this.active.get(agent);
    if (!proc) return;
    this.active.delete(agent);
    killProcessTree(proc);
    if (emitCancelled) {
      this.emit({
        agent,
        kind: 'done',
        exitCode: 130,
        cancelled: true,
      });
    }
  }

  openExternalInstall(agent: CliAgentId, rawCommand: string): void {
    this.cancelInstall(agent, false);
    const clean = rawCommand.trim();
    if (!clean) return;

    if (process.platform === 'win32') {
      const encoded = buildExternalInstallerEncodedCommand(agent, clean);
      try {
        const ps = spawn(
          'powershell.exe',
          [
            '-NoProfile',
            '-WindowStyle',
            'Hidden',
            '-Command',
            `Start-Process powershell.exe -ArgumentList '-NoLogo','-NoExit','-EncodedCommand','${encoded}'`,
          ],
          {
            cwd: homedir(),
            detached: true,
            windowsHide: true,
            stdio: 'ignore',
          }
        );
        ps.unref();
      } catch {
        // Ignore launch failures
      }
      return;
    }

    // Best-effort POSIX fallback
    try {
      const term = spawn('x-terminal-emulator', ['-e', clean], {
        detached: true,
        stdio: 'ignore',
      });
      term.unref();
    } catch {
      // Ignore
    }
  }

  cancelAll(): void {
    for (const agent of [...this.active.keys()]) {
      this.cancelInstall(agent, false);
    }
  }
}

export const cliInstaller = new CliInstaller();
