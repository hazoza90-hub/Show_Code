import {
  spawn,
  execFile,
  type ChildProcess,
  type ChildProcessWithoutNullStreams,
} from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { CliAgentId, CliToolStatus, PtyStartRequest } from '../../shared/types/ipc.ts';
import { isUnsafeWorkspaceRoot } from './fileSnapshotCache.ts';

const execFileAsync = promisify(execFile);

const CSC_PATH = join(
  process.env.SystemRoot || 'C:\\Windows',
  'Microsoft.NET',
  'Framework64',
  'v4.0.30319',
  'csc.exe'
);
const HOST_VERSION = 'v1';

const CONPTY_HOST_CS = `
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Win32.SafeHandles;

internal static class ConPtyHost
{
    private const uint EXTENDED_STARTUPINFO_PRESENT = 0x00080000;
    private const uint CREATE_UNICODE_ENVIRONMENT = 0x00000400;
    private const int PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE = 0x00020016;
    private const uint INFINITE = 0xFFFFFFFF;

    [StructLayout(LayoutKind.Sequential)]
    private struct COORD
    {
        public short X;
        public short Y;
        public COORD(short x, short y) { X = x; Y = y; }
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct STARTUPINFO
    {
        public int cb;
        public string lpReserved;
        public string lpDesktop;
        public string lpTitle;
        public int dwX;
        public int dwY;
        public int dwXSize;
        public int dwYSize;
        public int dwXCountChars;
        public int dwYCountChars;
        public int dwFillAttribute;
        public int dwFlags;
        public short wShowWindow;
        public short cbReserved2;
        public IntPtr lpReserved2;
        public IntPtr hStdInput;
        public IntPtr hStdOutput;
        public IntPtr hStdError;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct STARTUPINFOEX
    {
        public STARTUPINFO StartupInfo;
        public IntPtr lpAttributeList;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct PROCESS_INFORMATION
    {
        public IntPtr hProcess;
        public IntPtr hThread;
        public int dwProcessId;
        public int dwThreadId;
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool CreatePipe(out IntPtr hReadPipe, out IntPtr hWritePipe, IntPtr lpPipeAttributes, int nSize);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern int CreatePseudoConsole(COORD size, IntPtr hInput, IntPtr hOutput, uint dwFlags, out IntPtr phPC);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern int ResizePseudoConsole(IntPtr hPC, COORD size);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern void ClosePseudoConsole(IntPtr hPC);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool InitializeProcThreadAttributeList(IntPtr lpAttributeList, int dwAttributeCount, int dwFlags, ref IntPtr lpSize);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool UpdateProcThreadAttribute(IntPtr lpAttributeList, uint dwFlags, IntPtr Attribute, IntPtr lpValue, IntPtr cbSize, IntPtr lpPreviousValue, IntPtr lpReturnSize);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern void DeleteProcThreadAttributeList(IntPtr lpAttributeList);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool CreateProcessW(
        string lpApplicationName,
        StringBuilder lpCommandLine,
        IntPtr lpProcessAttributes,
        IntPtr lpThreadAttributes,
        bool bInheritHandles,
        uint dwCreationFlags,
        IntPtr lpEnvironment,
        string lpCurrentDirectory,
        ref STARTUPINFOEX lpStartupInfo,
        out PROCESS_INFORMATION lpProcessInformation);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern uint WaitForSingleObject(IntPtr hHandle, uint dwMilliseconds);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GetExitCodeProcess(IntPtr hProcess, out uint lpExitCode);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool TerminateProcess(IntPtr hProcess, uint uExitCode);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool CloseHandle(IntPtr hObject);

    public static int Main(string[] args)
    {
        if (args.Length < 4) return 2;
        short cols = Math.Max((short)20, short.Parse(args[0]));
        short rows = Math.Max((short)5, short.Parse(args[1]));
        string cwd = Encoding.UTF8.GetString(Convert.FromBase64String(args[2]));
        string cmdLine = Encoding.UTF8.GetString(Convert.FromBase64String(args[3]));

        IntPtr hPipeInRead, hPipeInWrite;
        IntPtr hPipeOutRead, hPipeOutWrite;
        if (!CreatePipe(out hPipeInRead, out hPipeInWrite, IntPtr.Zero, 0)) return 3;
        if (!CreatePipe(out hPipeOutRead, out hPipeOutWrite, IntPtr.Zero, 0)) return 4;

        IntPtr hPC;
        int hr = CreatePseudoConsole(new COORD(cols, rows), hPipeInRead, hPipeOutWrite, 0, out hPC);
        if (hr != 0 || hPC == IntPtr.Zero) return 5;

        IntPtr lpSize = IntPtr.Zero;
        InitializeProcThreadAttributeList(IntPtr.Zero, 1, 0, ref lpSize);
        IntPtr attrList = Marshal.AllocHGlobal(lpSize);
        if (!InitializeProcThreadAttributeList(attrList, 1, 0, ref lpSize)) return 6;
        if (!UpdateProcThreadAttribute(attrList, 0, (IntPtr)PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE, hPC, (IntPtr)IntPtr.Size, IntPtr.Zero, IntPtr.Zero)) return 7;

        var si = new STARTUPINFOEX();
        si.StartupInfo.cb = Marshal.SizeOf(typeof(STARTUPINFOEX));
        si.lpAttributeList = attrList;

        PROCESS_INFORMATION pi;
        var cmdBuilder = new StringBuilder(cmdLine);
        bool created = CreateProcessW(
            null,
            cmdBuilder,
            IntPtr.Zero,
            IntPtr.Zero,
            false,
            EXTENDED_STARTUPINFO_PRESENT | CREATE_UNICODE_ENVIRONMENT,
            IntPtr.Zero,
            string.IsNullOrEmpty(cwd) ? null : cwd,
            ref si,
            out pi);

        DeleteProcThreadAttributeList(attrList);
        Marshal.FreeHGlobal(attrList);
        CloseHandle(hPipeInRead);
        CloseHandle(hPipeOutWrite);

        if (!created)
        {
            ClosePseudoConsole(hPC);
            CloseHandle(hPipeInWrite);
            CloseHandle(hPipeOutRead);
            return 8;
        }

        var inStream = new FileStream(new SafeFileHandle(hPipeInWrite, true), FileAccess.Write);
        var outStream = new FileStream(new SafeFileHandle(hPipeOutRead, true), FileAccess.Read);
        var stdOut = Console.OpenStandardOutput();
        var stdIn = Console.OpenStandardInput();

        var outThread = new Thread(() =>
        {
            byte[] buf = new byte[8192];
            try
            {
                while (true)
                {
                    int n = outStream.Read(buf, 0, buf.Length);
                    if (n <= 0) break;
                    stdOut.Write(buf, 0, n);
                    stdOut.Flush();
                }
            }
            catch { }
        });
        outThread.IsBackground = true;
        outThread.Start();

        var inThread = new Thread(() =>
        {
            try
            {
                using (var reader = new StreamReader(stdIn, Encoding.UTF8))
                {
                    string line;
                    while ((line = reader.ReadLine()) != null)
                    {
                        if (line.StartsWith("I:"))
                        {
                            byte[] raw = Convert.FromBase64String(line.Substring(2));
                            inStream.Write(raw, 0, raw.Length);
                            inStream.Flush();
                        }
                        else if (line.StartsWith("R:"))
                        {
                            var parts = line.Substring(2).Split(',');
                            if (parts.Length == 2)
                            {
                                short nc = Math.Max((short)20, short.Parse(parts[0]));
                                short nr = Math.Max((short)5, short.Parse(parts[1]));
                                ResizePseudoConsole(hPC, new COORD(nc, nr));
                            }
                        }
                    }
                }
                // Stdin EOF: terminate child process
                TerminateProcess(pi.hProcess, 0);
            }
            catch { }
        });
        inThread.IsBackground = true;
        inThread.Start();

        WaitForSingleObject(pi.hProcess, INFINITE);
        uint exitCode = 0;
        GetExitCodeProcess(pi.hProcess, out exitCode);

        ClosePseudoConsole(hPC);
        try { inStream.Close(); } catch { }
        try { outStream.Close(); } catch { }
        CloseHandle(pi.hThread);
        CloseHandle(pi.hProcess);
        outThread.Join(300);

        return (int)exitCode;
    }
}
`;

function getBinCacheDir(): string {
  const base =
    process.env.LOCALAPPDATA ||
    join(homedir(), 'AppData', 'Local');
  return join(base, 'ShowCode', 'bin');
}

export function resolveSafeCliScratchDir(): string {
  const dir =
    process.platform === 'win32'
      ? join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'ShowCode', 'scratch')
      : join(homedir(), '.showcode', 'scratch');
  mkdirSync(dir, { recursive: true });
  return dir;
}

export async function ensureConPtyHostBinary(): Promise<string | null> {
  if (process.platform !== 'win32') return null;
  if (!existsSync(CSC_PATH)) return null;

  const binDir = getBinCacheDir();
  const exePath = join(binDir, `conpty-host-${HOST_VERSION}.exe`);
  if (existsSync(exePath)) return exePath;

  mkdirSync(binDir, { recursive: true });
  const csPath = join(binDir, `conpty-host-${HOST_VERSION}.cs`);
  writeFileSync(csPath, CONPTY_HOST_CS, 'utf-8');

  try {
    await execFileAsync(
      CSC_PATH,
      ['/nologo', '/optimize+', `/out:${exePath}`, csPath],
      { windowsHide: true, timeout: 20_000 }
    );
    return existsSync(exePath) ? exePath : null;
  } catch {
    return null;
  }
}

/**
 * Given candidate executable paths (e.g. from `where.exe` or direct filesystem probes),
 * prefers real Windows binaries (`.exe`, `.cmd`, `.bat`, `.ps1`) over extensionless Unix shims.
 */
export function selectWindowsExecutable(candidates: string[]): string | null {
  const existing = candidates.map((c) => c.trim()).filter((c) => Boolean(c) && existsSync(c));
  if (existing.length === 0) return null;

  if (process.platform === 'win32') {
    const extPriority = ['.exe', '.cmd', '.bat', '.ps1'];
    for (const ext of extPriority) {
      const match = existing.find((p) => p.toLowerCase().endsWith(ext));
      if (match) return match;
    }
  }
  return existing[0];
}

async function resolveExecutable(
  command: string,
  extraCandidates: string[]
): Promise<string | null> {
  const finder = process.platform === 'win32' ? 'where.exe' : 'which';
  const discovered: string[] = [];
  try {
    const { stdout } = await execFileAsync(finder, [command], {
      encoding: 'utf-8',
      windowsHide: true,
      timeout: 3000,
    });
    for (const raw of stdout.split(/\r?\n/)) {
      const cleaned = raw.trim();
      if (cleaned) discovered.push(cleaned);
    }
  } catch {
    // Check known direct install locations next
  }

  return selectWindowsExecutable([...discovered, ...extraCandidates]);
}

async function probeCliBinaryHealth(bin: string): Promise<{
  version: string | null;
  broken: boolean;
  brokenReason: string | null;
}> {
  const useShell = process.platform === 'win32' && /\.(cmd|bat|ps1)$/i.test(bin);
  try {
    const { stdout } = await execFileAsync(bin, ['--version'], {
      encoding: 'utf-8',
      windowsHide: true,
      shell: useShell,
      timeout: 4500,
    });
    const firstLine =
      stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find(Boolean) ?? null;
    return {
      version: firstLine,
      broken: false,
      brokenReason: null,
    };
  } catch (err) {
    const e = err as { stderr?: string; stdout?: string; message?: string };
    const rawMsg = `${e.stderr ?? ''}\n${e.stdout ?? ''}\n${e.message ?? ''}`;
    const conciseLine =
      rawMsg
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find((l) => /error:|missing|not found|failed|cannot/i.test(l)) ??
      rawMsg
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find(Boolean) ??
      'Binary health check failed';
    return {
      version: null,
      broken: true,
      brokenReason: conciseLine.slice(0, 220),
    };
  }
}

const CLI_TOOLS_CACHE_TTL_MS = 30_000;
let cachedCliTools: { ts: number; data: CliToolStatus[] } | null = null;
let inFlightCliToolsPromise: Promise<CliToolStatus[]> | null = null;

export function invalidateCliToolsCache(): void {
  cachedCliTools = null;
}

export async function checkCliTools(forceRefresh = false): Promise<CliToolStatus[]> {
  if (!forceRefresh && cachedCliTools && Date.now() - cachedCliTools.ts < CLI_TOOLS_CACHE_TTL_MS) {
    return cachedCliTools.data;
  }
  if (!forceRefresh && inFlightCliToolsPromise) {
    return await inFlightCliToolsPromise;
  }

  const runProbe = async (): Promise<CliToolStatus[]> => {
    const home = homedir();
    const appData = process.env.APPDATA || join(home, 'AppData', 'Roaming');
    const localAppData = process.env.LOCALAPPDATA || join(home, 'AppData', 'Local');

    const specs: Array<{
      id: CliAgentId;
      command: string;
      extraCandidates: string[];
      installCommand: string | null;
      docsUrl: string;
    }> = [
      {
        id: 'claude',
        command: 'claude',
        extraCandidates: [
          join(home, '.local', 'bin', 'claude.exe'),
          join(appData, 'npm', 'claude.cmd'),
        ],
        installCommand: 'npm install -g @anthropic-ai/claude-code@latest',
        docsUrl: 'https://docs.anthropic.com/en/docs/claude-code/setup',
      },
      {
        id: 'codex',
        command: 'codex',
        extraCandidates: [join(appData, 'npm', 'codex.cmd')],
        installCommand: 'npm install -g @openai/codex@latest',
        docsUrl: 'https://github.com/openai/codex',
      },
      {
        id: 'agy',
        command: 'agy',
        extraCandidates: [
          join(localAppData, 'agy', 'bin', 'agy.exe'),
          join(localAppData, 'agy', 'bin', 'agy.cmd'),
          join(home, '.local', 'bin', 'agy.exe'),
          join(home, '.local', 'bin', 'agy.cmd'),
          join(localAppData, 'Programs', 'antigravity', 'bin', 'agy.exe'),
          join(localAppData, 'Programs', 'antigravity', 'bin', 'agy.cmd'),
          join(localAppData, 'Programs', 'antigravity', 'resources', 'bin', 'agy.cmd'),
          join(home, '.gemini', 'antigravity', 'bin', 'agy.exe'),
          join(home, '.gemini', 'antigravity', 'bin', 'agy.cmd'),
          join(appData, 'npm', 'agy.cmd'),
        ],
        installCommand:
          process.platform === 'win32'
            ? 'irm https://antigravity.google/cli/install.ps1 | iex'
            : 'curl -fsSL https://antigravity.google/cli/install.sh | sh',
        docsUrl: 'https://antigravity.google/docs/cli/reference',
      },
      {
        id: 'opencode',
        command: 'opencode',
        extraCandidates: [
          join(appData, 'npm', 'opencode.cmd'),
          join(home, '.opencode', 'bin', 'opencode.exe'),
          join(home, '.opencode', 'bin', 'opencode.cmd'),
        ],
        installCommand: 'npm install -g opencode-ai',
        docsUrl: 'https://opencode.ai/docs',
      },
      {
        id: 'hermes',
        command: 'hermes',
        extraCandidates: [
          join(localAppData, 'hermes', 'bin', 'hermes.exe'),
          join(home, '.hermes', 'bin', 'hermes.exe'),
        ],
        installCommand:
          process.platform === 'win32'
            ? 'irm https://raw.githubusercontent.com/NousResearch/hermes-agent/main/scripts/install.ps1 | iex'
            : 'curl -fsSL https://raw.githubusercontent.com/NousResearch/hermes-agent/main/scripts/install.sh | bash',
        docsUrl: 'https://github.com/NousResearch/hermes-agent',
      },
    ];

    const results = await Promise.all(
      specs.map(async (spec): Promise<CliToolStatus> => {
        const resolvedPath = await resolveExecutable(spec.command, spec.extraCandidates);
        if (!resolvedPath) {
          return {
            id: spec.id,
            command: spec.command,
            installed: false,
            resolvedPath: null,
            installCommand: spec.installCommand,
            docsUrl: spec.docsUrl,
            version: null,
            broken: false,
            brokenReason: null,
          };
        }
        const health = await probeCliBinaryHealth(resolvedPath);
        return {
          id: spec.id,
          command: spec.command,
          installed: true,
          resolvedPath,
          installCommand: spec.installCommand,
          docsUrl: spec.docsUrl,
          version: health.version,
          broken: health.broken,
          brokenReason: health.brokenReason,
        };
      })
    );
    cachedCliTools = { ts: Date.now(), data: results };
    return results;
  };

  inFlightCliToolsPromise = runProbe();
  try {
    return await inFlightCliToolsPromise;
  } finally {
    inFlightCliToolsPromise = null;
  }
}

interface ActivePtySession {
  proc: ChildProcessWithoutNullStreams | ChildProcess;
  isConPty: boolean;
}

export class ConPtyManager {
  private readonly sessions = new Map<string, ActivePtySession>();
  private readonly activeTokens = new Map<string, symbol>();
  private readonly dataListeners = new Set<(sessionId: string, data: string) => void>();
  private readonly exitListeners = new Set<(sessionId: string, exitCode: number) => void>();

  onData(cb: (sessionId: string, data: string) => void): () => void {
    this.dataListeners.add(cb);
    return () => this.dataListeners.delete(cb);
  }

  onExit(cb: (sessionId: string, exitCode: number) => void): () => void {
    this.exitListeners.add(cb);
    return () => this.exitListeners.delete(cb);
  }

  private emitData(sessionId: string, data: string): void {
    for (const cb of this.dataListeners) cb(sessionId, data);
  }

  private emitExit(sessionId: string, exitCode: number): void {
    for (const cb of this.exitListeners) cb(sessionId, exitCode);
  }

  async startSession(req: PtyStartRequest): Promise<void> {
    this.kill(req.sessionId);
    const token = Symbol(req.sessionId);
    this.activeTokens.set(req.sessionId, token);

    const cwd =
      req.cwd && existsSync(req.cwd) && !isUnsafeWorkspaceRoot(req.cwd)
        ? req.cwd
        : resolveSafeCliScratchDir();
    const cols = Math.max(20, Math.min(400, req.cols || 80));
    const rows = Math.max(5, Math.min(200, req.rows || 24));

    let psCommand: string;
    if (req.initialCommand) {
      let effectiveCmd = req.initialCommand.trim();
      if (/^npm\s+install\b/i.test(effectiveCmd) && !/--loglevel\b/i.test(effectiveCmd)) {
        effectiveCmd = `${effectiveCmd} --loglevel=info`;
      }
      const escapedCmd = effectiveCmd.replace(/'/g, "''");
      psCommand = `powershell.exe -NoLogo -NoProfile -Command "& { ${escapedCmd}; exit $LASTEXITCODE }"`;
    } else if (req.agent === 'shell') {
      psCommand = 'powershell.exe -NoLogo -NoExit';
    } else {
      const tools = await checkCliTools();
      if (this.activeTokens.get(req.sessionId) !== token) return;
      const match = tools.find((t) => t.id === req.agent);
      const target = match?.resolvedPath ?? req.agent;
      const escapedTarget = target.replace(/'/g, "''");
      psCommand = `powershell.exe -NoLogo -NoExit -Command "& '${escapedTarget}'"`;
    }

    const hostExe = await ensureConPtyHostBinary();
    if (this.activeTokens.get(req.sessionId) !== token) return;
    if (hostExe && process.platform === 'win32') {
      const cwdB64 = Buffer.from(cwd, 'utf-8').toString('base64');
      const cmdB64 = Buffer.from(psCommand, 'utf-8').toString('base64');
      const proc = spawn(hostExe, [String(cols), String(rows), cwdB64, cmdB64], {
        cwd,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      this.sessions.set(req.sessionId, { proc, isConPty: true });

      proc.stdout.on('data', (chunk: Buffer) => {
        this.emitData(req.sessionId, chunk.toString('utf-8'));
      });
      proc.stderr.on('data', (chunk: Buffer) => {
        this.emitData(req.sessionId, chunk.toString('utf-8'));
      });
      proc.on('close', (code) => {
        if (this.sessions.get(req.sessionId)?.proc === proc) {
          this.sessions.delete(req.sessionId);
        }
        this.emitExit(req.sessionId, code ?? 0);
      });
      return;
    }

    // Fallback plain shell when csc.exe or ConPTY is unavailable
    const fallbackProc = spawn(
      process.platform === 'win32' ? 'powershell.exe' : 'bash',
      process.platform === 'win32' ? ['-NoLogo', '-NoProfile'] : [],
      { cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }
    );
    this.sessions.set(req.sessionId, { proc: fallbackProc, isConPty: false });
    fallbackProc.stdout?.on('data', (chunk: Buffer) => {
      this.emitData(req.sessionId, chunk.toString('utf-8'));
    });
    fallbackProc.stderr?.on('data', (chunk: Buffer) => {
      this.emitData(req.sessionId, chunk.toString('utf-8'));
    });
    fallbackProc.on('close', (code) => {
      if (this.sessions.get(req.sessionId)?.proc === fallbackProc) {
        this.sessions.delete(req.sessionId);
      }
      this.emitExit(req.sessionId, code ?? 0);
    });
    if (req.initialCommand) {
      fallbackProc.stdin?.write(`${req.initialCommand}\r\n`);
    } else if (req.agent !== 'shell') {
      fallbackProc.stdin?.write(`${req.agent}\r\n`);
    }
  }

  write(sessionId: string, data: string): void {
    const sess = this.sessions.get(sessionId);
    if (!sess || !sess.proc.stdin || sess.proc.stdin.destroyed) return;
    if (sess.isConPty) {
      const b64 = Buffer.from(data, 'utf-8').toString('base64');
      sess.proc.stdin.write(`I:${b64}\n`);
    } else {
      sess.proc.stdin.write(data);
    }
  }

  resize(sessionId: string, cols: number, rows: number): void {
    const sess = this.sessions.get(sessionId);
    if (!sess || !sess.isConPty || !sess.proc.stdin || sess.proc.stdin.destroyed) return;
    const c = Math.max(20, Math.min(400, Math.floor(cols)));
    const r = Math.max(5, Math.min(200, Math.floor(rows)));
    sess.proc.stdin.write(`R:${c},${r}\n`);
  }

  kill(sessionId: string): void {
    this.activeTokens.delete(sessionId);
    const sess = this.sessions.get(sessionId);
    if (!sess) return;
    this.sessions.delete(sessionId);
    try {
      sess.proc.stdin?.end();
      sess.proc.kill();
    } catch {
      // Ignore already exited processes
    }
  }

  killAll(): void {
    for (const id of [...this.sessions.keys()]) {
      this.kill(id);
    }
  }
}

export const conPtyManager = new ConPtyManager();
