import * as fs from 'node:fs';
import * as path from 'node:path';

export interface RunArgs {
  readonly runs: number;
  readonly against: string | undefined;
  readonly vitest: readonly string[];
}

export const currentVariant = 'current';
const defaultRuns = 5;

export function parseRunArgs(args: readonly string[]): RunArgs {
  let runs = defaultRuns;
  let against: string | undefined;
  const vitest: string[] = [];
  for (const arg of args) {
    if (arg.startsWith('--runs=')) {
      runs = Number(arg.slice('--runs='.length));
      if (!Number.isInteger(runs) || runs < 1) {
        throw new Error(`--runs takes a whole number from 1, not ${arg}`);
      }
    } else if (arg.startsWith('--against=')) {
      const value = arg.slice('--against='.length);
      if (value.trim() === '') {
        throw new Error(`--against takes a git ref, not ${arg}`);
      }
      against = value;
    } else {
      vitest.push(arg);
    }
  }
  return { runs, against, vitest };
}

export function variantName(ref: string): string {
  const sanitized = ref
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^\.+|\.+$/g, '');
  if (sanitized === '' || sanitized.toLowerCase() === currentVariant) {
    return `ref-${sanitized || 'base'}`;
  }
  return sanitized;
}

export function buildFolder(buildsDir: string, name: string): string {
  if (
    name === '' ||
    name === '.' ||
    name === '..' ||
    name.includes('/') ||
    name.includes('\\')
  ) {
    throw new Error(`Invalid perf build folder name: ${name}`);
  }
  const root = path.resolve(buildsDir);
  const into = path.resolve(root, name);
  if (path.dirname(into) !== root) {
    throw new Error(`Perf build folder escapes build root: ${name}`);
  }
  return into;
}

export function cachedBuildArtifacts(
  platform: NodeJS.Platform,
  arch: string,
): readonly string[] {
  const target = `${platform}-${arch}`;
  return [
    path.join('build', '7zip', target),
    path.join('build', 'exiftool', target),
    ...(platform === 'win32' ? [path.join('build', 'launcher')] : []),
  ];
}

export function cleanRoundTraces(folder: string): void {
  if (!fs.existsSync(folder)) {
    return;
  }
  for (const file of fs.readdirSync(folder)) {
    if (file.endsWith('.trace.json')) {
      fs.rmSync(path.join(folder, file));
    }
  }
}

export function runOrder(
  variants: readonly string[],
  rounds: number,
): { readonly variant: string; readonly round: number }[] {
  return Array.from({ length: rounds }, (_, index) => {
    const round = index + 1;
    const order = round % 2 === 1 ? variants : variants.toReversed();
    return order.map((variant) => ({ variant, round }));
  }).flat();
}
