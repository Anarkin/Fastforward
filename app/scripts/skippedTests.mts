import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';

export const skippedFile = path.join(
  import.meta.dirname,
  '..',
  'src',
  'test',
  'skipped.json',
);

const reportFile = 'test-durations.json';

const shardFolder = /^durations-(Linux|macOS|Windows)-\d+$/;

const platformsOfRunners: Readonly<Record<string, NodeJS.Platform>> = {
  Linux: 'linux',
  macOS: 'darwin',
  Windows: 'win32',
};

const skippedStatuses = new Set(['skipped', 'pending', 'todo']);

interface Report {
  readonly testResults: readonly {
    readonly name: string;
    readonly assertionResults: readonly {
      readonly fullName: string;
      readonly status: string;
    }[];
  }[];
}

type Skipped = Readonly<Record<string, readonly string[]>>;

const fileOf = (name: string): string => {
  const slashed = name.replaceAll('\\', '/');
  const at = slashed.indexOf('/src/test/');
  return at === -1 ? slashed : slashed.slice(at + 1);
};

export function skippedOfReport(report: Report): string[] {
  return report.testResults.flatMap(({ name, assertionResults }) =>
    assertionResults.flatMap(({ fullName, status }) =>
      skippedStatuses.has(status) ? [`${fileOf(name)} > ${fullName}`] : [],
    ),
  );
}

export function skippedIn(folder: string): Skipped {
  const skipped: Record<string, string[]> = {};
  for (const shard of fs.readdirSync(folder).toSorted()) {
    const runner = shardFolder.exec(shard)?.[1];
    const platform =
      runner === undefined ? undefined : platformsOfRunners[runner];
    if (platform === undefined) {
      continue;
    }
    const report: Report = JSON.parse(
      fs.readFileSync(path.join(folder, shard, reportFile), 'utf8'),
    );
    skipped[platform] = [
      ...(skipped[platform] ?? []),
      ...skippedOfReport(report),
    ];
  }
  return Object.fromEntries(
    Object.entries(skipped).map(([platform, names]) => [
      platform,
      names.toSorted(),
    ]),
  );
}

export function skipsChanged(
  skipped: Skipped,
  counted: Readonly<Record<string, number>>,
): string[] {
  return Object.entries(skipped).flatMap(([platform, names]) => {
    const expected = counted[platform] ?? 0;
    return names.length === expected
      ? []
      : [
          `${platform} skips ${names.length} tests rather than ${expected}:\n${names.map((name) => `  ${name}`).join('\n')}`,
        ];
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const folder = process.argv[2];
  if (folder === undefined) {
    throw new Error('Name the folder the reports of CI were downloaded into');
  }
  const changed = skipsChanged(
    skippedIn(folder),
    JSON.parse(fs.readFileSync(skippedFile, 'utf8')),
  );
  for (const line of changed) {
    console.error(line);
  }
  if (changed.length > 0) {
    console.error(
      `Update ${path.relative(process.cwd(), skippedFile)} once the tests skipped are as they should be`,
    );
    process.exitCode = 1;
  }
}
