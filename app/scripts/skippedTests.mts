import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { isRecord, isUnknownArray, ownPropertyOf } from './objects.mts';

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

function platformOfRunner(osName: string): NodeJS.Platform | undefined {
  if (osName.startsWith('ubuntu-')) {
    return 'linux';
  }
  if (osName.startsWith('macos-')) {
    return 'darwin';
  }
  if (osName.startsWith('windows-')) {
    return 'win32';
  }
  return undefined;
}

const ciWorkflowFile = path.join(
  import.meta.dirname,
  '..',
  '..',
  '.github',
  'workflows',
  'ci.yml',
);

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

function parseReport(value: unknown): Report {
  const results = ownPropertyOf(value, 'testResults');
  if (!isUnknownArray(results)) {
    throw new Error('Invalid Vitest report');
  }
  return {
    testResults: results.map((entry) => {
      const name = ownPropertyOf(entry, 'name');
      const assertions = ownPropertyOf(entry, 'assertionResults');
      if (typeof name !== 'string' || !isUnknownArray(assertions)) {
        throw new Error('Invalid Vitest test result');
      }
      return {
        name,
        assertionResults: assertions.map((assertion) => {
          const fullName = ownPropertyOf(assertion, 'fullName');
          const status = ownPropertyOf(assertion, 'status');
          if (typeof fullName !== 'string' || typeof status !== 'string') {
            throw new Error('Invalid Vitest assertion result');
          }
          return { fullName, status };
        }),
      };
    }),
  };
}

function parseCounts(value: unknown): Readonly<Record<string, number>> {
  if (!isRecord(value)) {
    throw new Error('Invalid skipped counts');
  }
  const counts: Record<string, number> = {};
  for (const [platform, count] of Object.entries(value)) {
    if (typeof count !== 'number') {
      throw new Error(`Invalid skipped count for ${platform}`);
    }
    counts[platform] = count;
  }
  return counts;
}

export function reportsIn(folder: string): {
  readonly skipped: Skipped;
  readonly shards: Readonly<Record<string, number>>;
} {
  const skipped: Record<string, string[]> = {};
  const shards: Record<string, number> = {};
  for (const shard of fs.readdirSync(folder).toSorted()) {
    const runner = shardFolder.exec(shard)?.[1];
    const platform =
      runner === undefined ? undefined : platformsOfRunners[runner];
    if (platform === undefined) {
      continue;
    }
    const report = parseReport(
      JSON.parse(fs.readFileSync(path.join(folder, shard, reportFile), 'utf8')),
    );
    skipped[platform] = [
      ...(skipped[platform] ?? []),
      ...skippedOfReport(report),
    ];
    shards[platform] = (shards[platform] ?? 0) + 1;
  }
  return {
    skipped: Object.fromEntries(
      Object.entries(skipped).map(([platform, names]) => [
        platform,
        names.toSorted(),
      ]),
    ),
    shards,
  };
}

export function skippedIn(folder: string): Skipped {
  return reportsIn(folder).skipped;
}

export function expectedShardsOf(
  workflow: string,
): Readonly<Record<string, number>> {
  const testJob = workflow
    .split(/^jobs:$/m)[1]
    ?.split(/^ {2}(?=[\w-]+:$)/m)
    .find((job) => job.startsWith('test:'));
  if (testJob === undefined) {
    throw new Error('CI workflow has no test job to count shards from.');
  }
  const counts: Record<string, number> = {};
  for (const [, osName] of testJob.matchAll(/^\s*-\s*os:\s*([\w.-]+)\s*$/gm)) {
    const platform = platformOfRunner(osName);
    if (platform === undefined) {
      throw new Error(`CI test matrix uses unrecognized runner os: ${osName}`);
    }
    counts[platform] = (counts[platform] ?? 0) + 1;
  }
  if (Object.keys(counts).length === 0) {
    throw new Error('CI test job defines no matrix shards to verify.');
  }
  return counts;
}

export function missingShards(
  shards: Readonly<Record<string, number>>,
  expected: Readonly<Record<string, number>>,
): string[] {
  return Object.entries(expected).flatMap(([platform, needed]) => {
    const got = shards[platform] ?? 0;
    return got === needed
      ? []
      : [`${platform} uploaded ${got} of ${needed} test shards`];
  });
}

export function skipsChanged(
  skipped: Skipped,
  counted: Readonly<Record<string, number>>,
): string[] {
  const platforms = new Set([...Object.keys(counted), ...Object.keys(skipped)]);
  return [...platforms].flatMap((platform) => {
    const names = skipped[platform];
    if (names === undefined) {
      return [`${platform} produced no test reports`];
    }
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
  const { skipped, shards } = reportsIn(folder);
  const missing = missingShards(
    shards,
    expectedShardsOf(fs.readFileSync(ciWorkflowFile, 'utf8')),
  );
  const changed = skipsChanged(
    skipped,
    parseCounts(JSON.parse(fs.readFileSync(skippedFile, 'utf8'))),
  );
  for (const line of [...missing, ...changed]) {
    console.error(line);
  }
  if (missing.length > 0 || changed.length > 0) {
    if (changed.length > 0) {
      console.error(
        `Update ${path.relative(process.cwd(), skippedFile)} once the tests skipped are as they should be`,
      );
    }
    process.exitCode = 1;
  }
}
