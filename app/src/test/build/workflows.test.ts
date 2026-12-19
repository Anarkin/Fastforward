import * as assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { format } from 'prettier';
import { afterAll, beforeAll, suite, test } from 'vitest';
import { installedGit } from '../helpers/repositories';
import { removeFolder, tempFolder } from '../helpers/tempFolders';

const root = path.join(__dirname, '..', '..', '..', '..');
const workflows = path.join(root, '.github', 'workflows');

function readWorkflow(name: string): string {
  return fs.readFileSync(path.join(workflows, name), 'utf8');
}

function readSummary(file: string): string {
  const bytes = fs.readFileSync(file);
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return bytes.subarray(2).toString('utf16le');
  }
  return bytes.toString('utf8');
}

function indentedBlock(text: string, marker: RegExp): string {
  const matched = marker.exec(text);
  assert.ok(matched, `missing block matching ${String(marker)}`);
  const lines = matched[1].split(/\r?\n/);
  const indent = Math.min(
    ...lines
      .filter((line) => line.trim() !== '')
      .map((line) => /^ */.exec(line)?.[0].length ?? 0),
  );
  return lines.map((line) => line.slice(indent)).join('\n');
}

async function bashPath(): Promise<string> {
  if (process.platform !== 'win32') {
    return 'bash';
  }
  let folder = path.dirname(await installedGit());
  while (!fs.existsSync(path.join(folder, 'usr', 'bin', 'bash.exe'))) {
    const parent = path.dirname(folder);
    assert.notStrictEqual(parent, folder, 'no bash beside git');
    folder = parent;
  }
  return path.join(folder, 'usr', 'bin', 'bash.exe');
}

suite('Workflow scripts', { timeout: 30_000 }, () => {
  let folder: string;
  let bash: string;

  beforeAll(async () => {
    folder = tempFolder('workflows');
    bash = await bashPath();
  });

  afterAll(() => removeFolder(folder));

  test('every workflow file parses as valid YAML', async () => {
    const files = fs
      .readdirSync(workflows)
      .filter((file) => file.endsWith('.yml') || file.endsWith('.yaml'))
      .toSorted();
    assert.ok(files.length > 0);
    for (const file of files) {
      await format(readWorkflow(file), { parser: 'yaml' });
    }
  });

  test('release workflow does not cancel an in-progress release', () => {
    const text = readWorkflow('release.yml');
    assert.match(
      text,
      /^concurrency:\r?\n {2}group: release-\$\{\{ github\.ref \}\}\r?\n {2}cancel-in-progress: false\r?$/m,
    );
  });

  test('ci workflow skips duplicate heavy jobs on release-tagged pushes to main and fails closed on API error', () => {
    const text = readWorkflow('ci.yml');
    assert.match(
      text,
      /^ {2}release-tag:\r?\n {4}if: "\$\{\{ github\.event_name == 'push' && github\.ref == 'refs\/heads\/main' && startsWith\(github\.event\.head_commit\.message, 'chore\(release\): '\) \}\}"\r?$/m,
    );
    const releaseGate =
      "!cancelled\\(\\) && \\(needs\\.release-tag\\.result == 'skipped' \\|\\| \\(needs\\.release-tag\\.result == 'success' && needs\\.release-tag\\.outputs\\.skip != 'true'\\)\\)";
    for (const [job, prefix] of [
      ['checks', ''],
      ['test', ''],
      ['playground', ''],
      ['package', '!inputs\\.skip-package && '],
    ] as const) {
      const pattern = new RegExp(
        `^ {2}${job}:\\r?\\n {4}needs: release-tag\\r?\\n {4}if: \\$\\{\\{ ${prefix}${releaseGate} \\}\\}\\r?$`,
        'm',
      );
      assert.match(text, pattern, `${job} should gate on release-tag`);
    }
    assert.match(
      text,
      /^ {2}skipped:\r?\n {4}needs: test\r?\n {4}if: \$\{\{ !cancelled\(\) && needs\.test\.result == 'success' \}\}\r?$/m,
      'skipped should run whenever test succeeds even when release-tag was skipped',
    );

    const checkStep = indentedBlock(
      text,
      / {2}release-tag:[\s\S]*? {6}- id: check[\s\S]*? {8}run: \|\r?\n((?: {10}.*\r?\n?)*)/,
    );

    const bin = path.join(folder, 'release-tag-bin');
    fs.mkdirSync(bin, { recursive: true });
    fs.writeFileSync(
      path.join(bin, 'gh'),
      [
        '#!/bin/sh',
        'printf "%s\\n" "$@" > "$FAKE_GH_ARGS"',
        'if [ "$FAKE_GH_FAIL" = "1" ]; then',
        '  echo "api down" >&2',
        '  exit 1',
        'fi',
        'printf "%s\\n" "$FAKE_GH_OUT"',
        '',
      ].join('\n'),
      { mode: 0o755 },
    );

    const bashToolsPath = [
      ...(process.platform === 'win32' ? [path.dirname(bash)] : []),
      process.env.PATH,
    ].join(path.delimiter);

    const runCheck = (
      name: string,
      out: string,
      fail = false,
    ): { status: number | null; output: string; args: string[] } => {
      const output = path.join(folder, `release-tag-${name}.out`);
      const argsFile = path.join(folder, `release-tag-${name}.args`);
      const ran = spawnSync(bash, ['-euo', 'pipefail', '-c', checkStep], {
        cwd: folder,
        env: {
          ...process.env,
          PATH: [bin, bashToolsPath].join(path.delimiter),
          GH_TOKEN: 'test',
          SHA: 'abc123',
          REPO: 'owner/repo',
          FAKE_GH_OUT: out,
          FAKE_GH_FAIL: fail ? '1' : '0',
          FAKE_GH_ARGS: argsFile.replaceAll('\\', '/'),
          GITHUB_OUTPUT: output.replaceAll('\\', '/'),
        },
        encoding: 'utf8',
      });
      return {
        status: ran.status,
        output: fs.existsSync(output)
          ? fs.readFileSync(output, 'utf8').trim()
          : '',
        args: fs.existsSync(argsFile)
          ? fs.readFileSync(argsFile, 'utf8').trim().split(/\r?\n/)
          : [],
      };
    };

    const expectedGhArgs = [
      'api',
      '--paginate',
      'repos/owner/repo/tags?per_page=100',
      '--jq',
      '.[] | select((.name | startswith("v")) and .commit.sha == env.SHA) | .name',
    ];
    assert.deepStrictEqual(runCheck('tagged', 'v37.0.0'), {
      status: 0,
      output: 'skip=true',
      args: expectedGhArgs,
    });
    assert.deepStrictEqual(runCheck('multi-page', 'v37.0.0\nv37.0.1'), {
      status: 0,
      output: 'skip=true',
      args: expectedGhArgs,
    });
    assert.deepStrictEqual(runCheck('untagged', ''), {
      status: 0,
      output: 'skip=false',
      args: expectedGhArgs,
    });
    assert.deepStrictEqual(runCheck('error', '', true), {
      status: 1,
      output: '',
      args: expectedGhArgs,
    });
  });

  test('stress workflow clamps negative or zero counts, splits whitespace without globbing, and runs zero times when TIMES is 0', () => {
    const text = readWorkflow('stress.yml');
    assert.doesNotMatch(text, /foreach \(\$run in 1\.\.\[int\]\$env:TIMES\)/);

    const shareStep = indentedBlock(
      text,
      / {6}- id: share\r?\n[\s\S]*? {8}run: \|\r?\n((?: {10}.*\r?\n?)*)/,
    );
    const pwshStep = indentedBlock(
      text,
      /shell: pwsh\r?\n {8}env:\r?\n[\s\S]*? {8}run: \|\r?\n((?: {10}.*\r?\n?)*)/,
    );
    const bashStep = indentedBlock(
      text,
      /shell: bash\r?\n {8}env:\r?\n[\s\S]*? {8}run: \|\r?\n((?: {10}.*\r?\n?)*)/,
    );

    const bashToolsPath = [
      ...(process.platform === 'win32' ? [path.dirname(bash)] : []),
      process.env.PATH,
    ].join(path.delimiter);

    const shareParts = (times: string, jobs: string): unknown => {
      const output = path.join(folder, `share-${times}-${jobs}.out`);
      const ran = spawnSync(bash, ['-euo', 'pipefail', '-c', shareStep], {
        cwd: folder,
        env: {
          ...process.env,
          PATH: bashToolsPath,
          TIMES: times,
          JOBS: jobs,
          GITHUB_OUTPUT: output.replaceAll('\\', '/'),
        },
        encoding: 'utf8',
      });
      assert.strictEqual(ran.status, 0, ran.stderr);
      const line = fs.readFileSync(output, 'utf8').trim();
      assert.ok(line.startsWith('parts='), line);
      return JSON.parse(line.slice('parts='.length));
    };

    assert.deepStrictEqual(shareParts('0', '5'), [{ part: 1, times: 0 }]);
    assert.deepStrictEqual(shareParts('-3', '5'), [{ part: 1, times: 0 }]);
    assert.deepStrictEqual(shareParts('7', '3'), [
      { part: 1, times: 3 },
      { part: 2, times: 2 },
      { part: 3, times: 2 },
    ]);

    const work = path.join(folder, 'work');
    const bin = path.join(folder, 'bin');
    fs.mkdirSync(work, { recursive: true });
    fs.mkdirSync(bin, { recursive: true });
    fs.writeFileSync(path.join(work, 'a.test.ts'), '');
    fs.writeFileSync(path.join(work, 'b.test.ts'), '');

    fs.writeFileSync(
      path.join(bin, 'npx'),
      [
        '#!/bin/sh',
        'printf "%s\\n" "$@" >> "$NPX_LOG"',
        'printf "%s\\n" "---" >> "$NPX_LOG"',
        '',
      ].join('\n'),
      { mode: 0o755 },
    );

    const bashLog = path.join(folder, 'bash-npx.log');
    const bashSummary = path.join(folder, 'bash-summary.txt');
    const bashEnv = {
      ...process.env,
      PATH: [bin, bashToolsPath].join(path.delimiter),
      RUNNER_OS: 'macOS',
      FILES: '*.test.ts\n  other.test.ts',
      TIMES: '1',
      EVERY: 'false',
      NPX_LOG: bashLog.replaceAll('\\', '/'),
      GITHUB_STEP_SUMMARY: bashSummary.replaceAll('\\', '/'),
    };
    const bashRun = spawnSync(bash, ['-euo', 'pipefail', '-c', bashStep], {
      cwd: work,
      env: bashEnv,
      encoding: 'utf8',
    });
    assert.strictEqual(bashRun.status, 0, bashRun.stderr);
    assert.deepStrictEqual(
      fs.readFileSync(bashLog, 'utf8').trim().split(/\r?\n/),
      ['vitest', 'run', '*.test.ts', 'other.test.ts', '---'],
    );
    assert.match(
      fs.readFileSync(bashSummary, 'utf8'),
      /0 of 1 runs failed, of 1 asked/,
    );

    const bashZeroLog = path.join(folder, 'bash-zero-npx.log');
    const bashZeroSummary = path.join(folder, 'bash-zero-summary.txt');
    const bashZero = spawnSync(bash, ['-euo', 'pipefail', '-c', bashStep], {
      cwd: work,
      env: {
        ...bashEnv,
        TIMES: '0',
        NPX_LOG: bashZeroLog.replaceAll('\\', '/'),
        GITHUB_STEP_SUMMARY: bashZeroSummary.replaceAll('\\', '/'),
      },
      encoding: 'utf8',
    });
    assert.strictEqual(bashZero.status, 0, bashZero.stderr);
    assert.ok(!fs.existsSync(bashZeroLog));
    assert.match(
      fs.readFileSync(bashZeroSummary, 'utf8'),
      /0 of 0 runs failed, of 0 asked/,
    );

    if (process.platform === 'win32') {
      const logger = path.join(bin, 'logArgs.cjs');
      fs.writeFileSync(
        logger,
        "const fs = require('node:fs'); fs.appendFileSync(process.env.NPX_LOG, [...process.argv.slice(2), '---'].join('\\n') + '\\n');\n",
      );
      fs.writeFileSync(
        path.join(bin, 'npx.cmd'),
        `@echo off\r\n"${process.execPath}" "${logger}" %*\r\n`,
      );

      const pwshZeroLog = path.join(folder, 'pwsh-zero-npx.log');
      const pwshZeroSummary = path.join(folder, 'pwsh-zero-summary.txt');
      const pwshZero = spawnSync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', pwshStep],
        {
          cwd: work,
          env: {
            ...process.env,
            PATH: [bin, process.env.PATH].join(path.delimiter),
            FILES: '*.test.ts',
            TIMES: '0',
            EVERY: 'false',
            NPX_LOG: pwshZeroLog,
            GITHUB_STEP_SUMMARY: pwshZeroSummary,
          },
          encoding: 'utf8',
        },
      );
      assert.strictEqual(pwshZero.status, 0, pwshZero.stderr);
      assert.ok(!fs.existsSync(pwshZeroLog));
      assert.match(
        readSummary(pwshZeroSummary),
        /0 of 0 runs failed, of 0 asked/,
      );

      const pwshOneLog = path.join(folder, 'pwsh-one-npx.log');
      const pwshOneSummary = path.join(folder, 'pwsh-one-summary.txt');
      const pwshOne = spawnSync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', pwshStep],
        {
          cwd: work,
          env: {
            ...process.env,
            PATH: [bin, process.env.PATH].join(path.delimiter),
            FILES: '*.test.ts\n  other.test.ts',
            TIMES: '1',
            EVERY: 'false',
            NPX_LOG: pwshOneLog,
            GITHUB_STEP_SUMMARY: pwshOneSummary,
          },
          encoding: 'utf8',
        },
      );
      assert.strictEqual(pwshOne.status, 0, pwshOne.stderr);
      assert.deepStrictEqual(
        fs.readFileSync(pwshOneLog, 'utf8').trim().split(/\r?\n/),
        ['vitest', 'run', '*.test.ts', 'other.test.ts', '---'],
      );
      assert.match(
        readSummary(pwshOneSummary),
        /0 of 1 runs failed, of 1 asked/,
      );
    }
  });
});
