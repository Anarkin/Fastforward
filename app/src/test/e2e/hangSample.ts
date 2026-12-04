import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

export function processesOfGroup(listed: string, group: number): string[] {
  const [header = '', ...rows] = listed.split('\n');
  return [
    header,
    ...rows.filter((row) => row.trim().split(/\s+/)[2] === String(group)),
  ];
}

export function groupListed(group: number | undefined): string[] {
  if (process.platform === 'win32' || group === undefined) {
    return [];
  }
  const listed = spawnSync('ps', ['-axo', 'pid,ppid,pgid,stat,etime,command'], {
    encoding: 'utf8',
    timeout: 10_000,
  });
  return processesOfGroup(listed.stdout, group).map((row) => row.slice(0, 200));
}

export function processSectionOf(
  spindump: string,
  pid: number,
  count: number,
): string[] {
  const lines = spindump.split('\n');
  const start = lines.findIndex(
    (line) => line.startsWith('Process:') && line.includes(`[${pid}]`),
  );
  if (start === -1) {
    return lines.filter((line) => line !== '').slice(0, count);
  }
  const end = lines.findIndex(
    (line, index) => index > start && line.startsWith('Process:'),
  );
  return lines
    .slice(start, end === -1 ? undefined : end)
    .filter((line) => line !== '')
    .slice(0, count);
}

export function kernelStacksOf(pid: number | undefined): string[] {
  if (process.platform !== 'darwin' || pid === undefined) {
    return [];
  }
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'spindump-'));
  const file = path.join(folder, 'spindump.txt');
  try {
    const dumped = spawnSync(
      'sudo',
      ['-n', 'spindump', String(pid), '1', '-file', file],
      { encoding: 'utf8', timeout: 40_000 },
    );
    const written = fs.existsSync(file)
      ? fs.readFileSync(file, 'utf8')
      : `${dumped.stdout}${dumped.stderr}spindump ended with ${String(dumped.status ?? dumped.signal)}`;
    return processSectionOf(written, pid, 150);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

export function fsyncTook(folder: string): number {
  const file = path.join(folder, 'fsync-probe');
  const started = performance.now();
  const handle = fs.openSync(file, 'w');
  try {
    fs.writeSync(handle, Buffer.alloc(4096));
    fs.fsyncSync(handle);
  } finally {
    fs.closeSync(handle);
    fs.rmSync(file, { force: true });
  }
  return performance.now() - started;
}
