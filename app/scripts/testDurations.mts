import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { isUnknownArray, ownPropertyOf } from './objects.mts';
import { ghCli, type Gh } from './ciRun.mts';

export type Durations = Readonly<
  Partial<Record<NodeJS.Platform, Readonly<Record<string, number>>>>
>;

export const durationsFile = path.join(
  import.meta.dirname,
  '..',
  'src',
  'test',
  'durations.json',
);

export const artifactPrefix = 'durations-';
export const reportFile = 'test-durations.json';

const platformsOfRunners: Readonly<Record<string, NodeJS.Platform>> = {
  Linux: 'linux',
  macOS: 'darwin',
  Windows: 'win32',
};

interface Report {
  readonly testResults: readonly {
    readonly name: string;
    readonly startTime: number;
    readonly endTime: number;
  }[];
}

const sortedEntries = <T,>(record: Readonly<Record<string, T>>) =>
  Object.entries(record).toSorted(([one], [other]) =>
    one < other ? -1 : one > other ? 1 : 0,
  );

export function secondsOfReport(report: Report): Record<string, number> {
  return Object.fromEntries(
    report.testResults.flatMap(({ name, startTime, endTime }) => {
      const slashed = name.replaceAll('\\', '/');
      const at = slashed.indexOf('/src/test/');
      return at === -1
        ? []
        : [[slashed.slice(at + 1), Math.round((endTime - startTime) / 1000)]];
    }),
  );
}

function parseReport(value: unknown): Report {
  const results = ownPropertyOf(value, 'testResults');
  if (!isUnknownArray(results)) {
    throw new Error('Invalid Vitest duration report');
  }
  return {
    testResults: results.map((entry) => {
      const name = ownPropertyOf(entry, 'name');
      const startTime = ownPropertyOf(entry, 'startTime');
      const endTime = ownPropertyOf(entry, 'endTime');
      if (
        typeof name !== 'string' ||
        typeof startTime !== 'number' ||
        typeof endTime !== 'number'
      ) {
        throw new Error('Invalid Vitest duration entry');
      }
      return { name, startTime, endTime };
    }),
  };
}

export async function latestDurations(
  gh: Gh,
  folder: string,
): Promise<Durations> {
  const parsedRuns: unknown = JSON.parse(
    await gh(
      'run',
      'list',
      '--workflow',
      'ci.yml',
      '--branch',
      'main',
      '--status',
      'success',
      '--limit',
      '10',
      '--json',
      'databaseId',
    ),
  );
  const runIds = isUnknownArray(parsedRuns)
    ? parsedRuns
        .map((entry) => ownPropertyOf(entry, 'databaseId'))
        .filter((id): id is number => typeof id === 'number')
    : [];
  if (runIds.length === 0) {
    throw new Error('No run of CI on main has passed to read durations from');
  }
  let run: { databaseId: number } | undefined;
  let artifacts: string[] = [];
  for (const runId of runIds) {
    const found = [
      ...new Set(
        (
          await gh(
            'api',
            `repos/{owner}/{repo}/actions/runs/${runId}/artifacts?per_page=100`,
            '--jq',
            '.artifacts[] | select(.expired | not) | .name',
          )
        )
          .split(/\r?\n/)
          .map((name) => name.trim())
          .filter(
            (name) =>
              name.startsWith(artifactPrefix) && path.basename(name) === name,
          ),
      ),
    ];
    if (found.length > 0) {
      run = { databaseId: runId };
      artifacts = found;
      break;
    }
  }
  if (run === undefined) {
    throw new Error(
      runIds.length === 1
        ? `Run ${runIds[0]} has no unexpired duration artifacts`
        : `None of the last ${runIds.length} runs of CI on main have unexpired duration artifacts`,
    );
  }
  await Promise.all(
    artifacts.map((name) =>
      gh(
        'run',
        'download',
        String(run.databaseId),
        '--name',
        name,
        '--dir',
        path.join(folder, name),
      ),
    ),
  );
  const byPlatform: Partial<Record<NodeJS.Platform, Record<string, number>>> =
    {};
  for (const artifact of fs.readdirSync(folder)) {
    const [runner = ''] = artifact.slice(artifactPrefix.length).split('-');
    const platform = platformsOfRunners[runner];
    const report = path.join(folder, artifact, reportFile);
    if (platform !== undefined && fs.existsSync(report)) {
      const merged = (byPlatform[platform] ??= {});
      const seconds = secondsOfReport(
        parseReport(JSON.parse(fs.readFileSync(report, 'utf8'))),
      );
      const twice = Object.keys(seconds).filter((file) => file in merged);
      if (twice.length > 0) {
        throw new Error(
          `The shards of ${platform} ran ${twice.length} files twice, as ${twice.toSorted()[0]}: its machines split the files in different ways, so as many files ran on none of them`,
        );
      }
      Object.assign(merged, seconds);
    }
  }
  const missing = Object.values(platformsOfRunners)
    .filter((platform) => {
      const entries = byPlatform[platform];
      return entries === undefined || Object.keys(entries).length === 0;
    })
    .toSorted();
  if (missing.length > 0) {
    throw new Error(
      `Run ${run.databaseId} is missing duration reports for ${missing.join(', ')}`,
    );
  }
  return Object.fromEntries(
    sortedEntries(byPlatform).map(([platform, seconds]) => [
      platform,
      Object.fromEntries(sortedEntries(seconds)),
    ]),
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'test-durations-'));
  try {
    const durations = await latestDurations(ghCli, folder);
    fs.writeFileSync(durationsFile, `${JSON.stringify(durations, null, 2)}\n`);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}
