import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const threadStart = /^\s+\d+ Thread_/;

export function mainThreadOf(sample: string, count: number): string[] {
  const lines = sample.split('\n');
  const start = lines.findIndex(
    (line) => threadStart.test(line) && line.includes('com.apple.main-thread'),
  );
  if (start === -1) {
    return lines.filter((line) => line !== '').slice(0, count);
  }
  const end = lines.findIndex(
    (line, index) => index > start && !line.startsWith('    +'),
  );
  return lines.slice(start, end === -1 ? undefined : end).slice(0, count);
}

export function everyThreadOf(sample: string, frames: number): string[] {
  const kept: string[] = [];
  let thread: string[] = [];
  const ended = () => {
    const [header, ...stack] = thread;
    if (header !== undefined) {
      kept.push(header.trim(), ...stack.slice(-frames));
    }
    thread = [];
  };
  for (const line of sample.split('\n')) {
    if (threadStart.test(line)) {
      ended();
      thread = [line];
    } else if (thread.length > 0 && line.startsWith('    +')) {
      thread.push(line);
    } else {
      ended();
    }
  }
  ended();
  return kept;
}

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

export function threadsSampled(pid: number | undefined): string[] {
  if (process.platform !== 'darwin' || pid === undefined) {
    return [];
  }
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'hang-'));
  const file = path.join(folder, 'sample.txt');
  try {
    const sampled = spawnSync(
      'sample',
      [String(pid), '1', '-mayDie', '-file', file],
      { encoding: 'utf8', timeout: 40_000 },
    );
    const written = fs.existsSync(file)
      ? fs.readFileSync(file, 'utf8')
      : [
          sampled.stdout,
          sampled.stderr,
          `sample ended with ${String(sampled.status ?? sampled.signal)}${sampled.error === undefined ? '' : `: ${sampled.error.message}`}`,
        ].join('\n');
    return [
      ...mainThreadOf(written, 120),
      'The deepest frames of every thread:',
      ...everyThreadOf(written, 8),
    ];
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}
