import * as assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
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

suite('Workflow scripts', () => {
  let folder: string;
  let bash: string;

  beforeAll(async () => {
    folder = tempFolder('workflows');
    bash = await bashPath();
  });

  afterAll(() => removeFolder(folder));

  test('release workflow does not cancel an in-progress release', () => {
    const text = readWorkflow('release.yml');
    assert.match(
      text,
      /^concurrency:\r?\n {2}group: release-\$\{\{ github\.ref \}\}\r?\n {2}cancel-in-progress: false\r?$/m,
    );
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
