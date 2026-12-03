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

export function mainThreadSampled(pid: number | undefined): string[] {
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
    return mainThreadOf(written, 120);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}
