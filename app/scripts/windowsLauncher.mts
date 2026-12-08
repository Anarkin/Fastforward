import { brand } from '../src/lib/shared/brand.ts';
import { spawnSync } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

export function windowsLauncherSource(program: string): string {
  const escaped = program.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
  return [
    'using System;',
    'using System.IO;',
    'using System.Runtime.InteropServices;',
    'using System.Text;',
    '',
    'public static class Launcher {',
    '  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]',
    '  private struct StartupInfo {',
    '    public int cb;',
    '    public string lpReserved;',
    '    public string lpDesktop;',
    '    public string lpTitle;',
    '    public int dwX;',
    '    public int dwY;',
    '    public int dwXSize;',
    '    public int dwYSize;',
    '    public int dwXCountChars;',
    '    public int dwYCountChars;',
    '    public int dwFillAttribute;',
    '    public int dwFlags;',
    '    public short wShowWindow;',
    '    public short cbReserved2;',
    '    public IntPtr lpReserved2;',
    '    public IntPtr hStdInput;',
    '    public IntPtr hStdOutput;',
    '    public IntPtr hStdError;',
    '  }',
    '',
    '  [StructLayout(LayoutKind.Sequential)]',
    '  private struct ProcessInformation {',
    '    public IntPtr hProcess;',
    '    public IntPtr hThread;',
    '    public int dwProcessId;',
    '    public int dwThreadId;',
    '  }',
    '',
    '  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]',
    '  private static extern IntPtr GetCommandLineW();',
    '',
    '  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]',
    '  private static extern bool CreateProcessW(',
    '    string lpApplicationName,',
    '    StringBuilder lpCommandLine,',
    '    IntPtr lpProcessAttributes,',
    '    IntPtr lpThreadAttributes,',
    '    bool bInheritHandles,',
    '    uint dwCreationFlags,',
    '    IntPtr lpEnvironment,',
    '    string lpCurrentDirectory,',
    '    ref StartupInfo lpStartupInfo,',
    '    out ProcessInformation lpProcessInformation',
    '  );',
    '',
    '  [DllImport("kernel32.dll", SetLastError = true)]',
    '  private static extern bool CloseHandle(IntPtr hObject);',
    '',
    '  private static string TailOf(string commandLine) {',
    '    int index = 0;',
    '    int length = commandLine.Length;',
    "    while (index < length && (commandLine[index] == ' ' || commandLine[index] == '\\t')) {",
    '      index++;',
    '    }',
    '    bool quoted = false;',
    '    while (index < length) {',
    '      char ch = commandLine[index];',
    "      if (ch == '\"') {",
    '        quoted = !quoted;',
    "      } else if (!quoted && (ch == ' ' || ch == '\\t')) {",
    '        break;',
    '      }',
    '      index++;',
    '    }',
    "    while (index < length && (commandLine[index] == ' ' || commandLine[index] == '\\t')) {",
    '      index++;',
    '    }',
    "    return commandLine.Substring(index).TrimEnd(' ', '\\t');",
    '  }',
    '',
    '  public static int Main() {',
    '    string self = typeof(Launcher).Assembly.Location;',
    '    string dir = Path.GetDirectoryName(self) ?? "";',
    `    string exe = Path.GetFullPath(Path.Combine(dir, "..", "${escaped}"));`,
    '    string raw = Marshal.PtrToStringUni(GetCommandLineW()) ?? "";',
    '    string tail = TailOf(raw);',
    '    string args = tail.Length == 0 ? "-- ." : "-- " + tail.Replace("\\\\\\"", "\\\\.\\"");',
    '    StringBuilder commandLine = new StringBuilder("\\"" + exe + "\\" " + args);',
    '    StartupInfo startup = new StartupInfo();',
    '    startup.cb = Marshal.SizeOf(startup);',
    '    ProcessInformation process;',
    '    if (!CreateProcessW(',
    '      exe,',
    '      commandLine,',
    '      IntPtr.Zero,',
    '      IntPtr.Zero,',
    '      false,',
    '      0,',
    '      IntPtr.Zero,',
    '      null,',
    '      ref startup,',
    '      out process',
    '    )) {',
    '      int code = Marshal.GetLastWin32Error();',
    '      Console.Error.WriteLine("Could not start " + exe + " (error " + code + ").");',
    '      return 1;',
    '    }',
    '    CloseHandle(process.hThread);',
    '    CloseHandle(process.hProcess);',
    '    return 0;',
    '  }',
    '}',
    '',
  ].join('\n');
}

interface CompileResult {
  readonly status: number | null;
  readonly stdout: string | null;
  readonly stderr: string | null;
  readonly error?: Error | undefined;
}

export type CompileLauncher = (
  sourceFile: string,
  outputFile: string,
) => CompileResult;

function csharpCompiler(env: NodeJS.ProcessEnv = process.env): string {
  const systemRoot = env.SystemRoot ?? env.SYSTEMROOT ?? 'C:\\Windows';
  for (const folder of ['Framework64', 'Framework']) {
    const candidate = path.join(
      systemRoot,
      'Microsoft.NET',
      folder,
      'v4.0.30319',
      'csc.exe',
    );
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error('Could not find csc.exe in Microsoft.NET Framework 4.');
}

function compileWithCsc(sourceFile: string, outputFile: string): CompileResult {
  return spawnSync(
    csharpCompiler(),
    [
      '/nologo',
      '/target:exe',
      '/optimize+',
      '/platform:anycpu',
      '/codepage:65001',
      '/utf8output',
      `/out:${outputFile}`,
      sourceFile,
    ],
    { encoding: 'utf8' },
  );
}

function sha256(text: string): string {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function isCurrent(output: string, stamp: string, digest: string): boolean {
  try {
    return (
      fs.existsSync(output) && fs.readFileSync(stamp, 'utf8').trim() === digest
    );
  } catch {
    return false;
  }
}

function removeQuietly(file: string): void {
  try {
    fs.rmSync(file, { force: true, maxRetries: 5, retryDelay: 50 });
  } catch {}
}

export function ensureWindowsLauncher(
  output: string,
  program = `${brand.name}.exe`,
  platform: NodeJS.Platform = process.platform,
  compile: CompileLauncher = compileWithCsc,
): 'built' | 'kept' | 'unsupported' {
  if (platform !== 'win32') {
    return 'unsupported';
  }
  const source = windowsLauncherSource(program);
  const digest = sha256(source);
  const stamp = `${output}.sha256`;
  if (isCurrent(output, stamp, digest)) {
    return 'kept';
  }
  const folder = path.dirname(output);
  fs.mkdirSync(folder, { recursive: true });
  const id = `${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  const sourceFile = path.join(folder, `${id}.cs`);
  const builtFile = path.join(folder, `${id}.exe`);
  const stampFile = path.join(folder, `${id}.sha256`);
  fs.writeFileSync(sourceFile, source, 'utf8');
  try {
    const compiled = compile(sourceFile, builtFile);
    if (compiled.error !== undefined || compiled.status !== 0) {
      const details = [
        compiled.error?.message,
        compiled.stdout,
        compiled.stderr,
      ]
        .filter(
          (part): part is string =>
            typeof part === 'string' && part.trim() !== '',
        )
        .join('\n');
      throw new Error(`Compiling Windows launcher failed:\n${details}`);
    }
    try {
      fs.renameSync(builtFile, output);
    } catch (error) {
      if (isCurrent(output, stamp, digest)) {
        return 'kept';
      }
      throw error;
    }
    fs.writeFileSync(stampFile, `${digest}\n`, 'utf8');
    try {
      fs.renameSync(stampFile, stamp);
    } catch (error) {
      if (isCurrent(output, stamp, digest)) {
        return 'kept';
      }
      throw error;
    }
    return 'built';
  } finally {
    removeQuietly(sourceFile);
    removeQuietly(builtFile);
    removeQuietly(stampFile);
  }
}
