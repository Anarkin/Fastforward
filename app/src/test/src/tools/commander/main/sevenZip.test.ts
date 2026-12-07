import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import {
  sevenZipAt,
  sevenZipProgram,
} from '../../../../../tools/commander/main/sevenZip';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

function waitPid(file: string): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const start = Date.now();
    const check = () => {
      if (fs.existsSync(file) && fs.readFileSync(file, 'utf8').trim() !== '') {
        resolve(Number(fs.readFileSync(file, 'utf8').trim()));
        return;
      }
      if (Date.now() - start > 5000) {
        reject(new Error(`timed out waiting for ${file}`));
        return;
      }
      setTimeout(check, 20);
    };
    check();
  });
}

suite('sevenZipAt', () => {
  const node = sevenZipAt(process.execPath);

  test('runs 7-Zip in the folder asked for, so the items it packs keep the folders they are in under it', async () => {
    const folder = tempFolder('cwd');
    try {
      const run = await node(['-e', 'process.stdout.write(process.cwd())'], {
        cwd: folder,
      });
      assert.strictEqual(
        fs.realpathSync.native(run.output),
        fs.realpathSync.native(folder),
      );
    } finally {
      removeFolder(folder);
    }
  });

  test('pipes what 7-Zip writes into a second 7-Zip, telling the progress the first writes to its errors and ending as the second does, or as the first when it fails', async () => {
    const told: string[] = [];
    const passed = await node(
      [
        '-e',
        "process.stderr.write(' 50% 1 - a.txt'); process.stdout.write('tar')",
      ],
      {
        pipeInto: [
          '-e',
          "let read = ''; process.stdin.on('data', (data) => (read += data)); process.stdin.on('end', () => process.stdout.write(`gzip of ${read}`))",
        ],
        onOutput: (text) => told.push(text),
      },
    );
    assert.deepStrictEqual(
      [passed.code, passed.output, told.join('')],
      [0, 'gzip of tar', ' 50% 1 - a.txt'],
    );

    const failed = await node(
      ['-e', "process.stderr.write('ERROR: locked'); process.exit(2)"],
      { pipeInto: ['-e', 'process.stdin.resume()'] },
    );
    assert.deepStrictEqual(
      [failed.code, failed.errors.includes('ERROR: locked')],
      [2, true],
    );
  });

  test('ends as the second 7-Zip does once it fails while the first still writes to it, stopping the first, which would wait for ever on a pipe nobody reads', async () => {
    const failed = await node(
      [
        '-e',
        'const piece = Buffer.alloc(65536, 1); const more = () => process.stdout.write(piece, more); more()',
      ],
      {
        pipeInto: [
          '-e',
          "process.stderr.write('ERROR: disk full'); process.exit(2)",
        ],
      },
    );

    assert.deepStrictEqual(
      [failed.code, failed.errors.includes('ERROR: disk full')],
      [2, true],
    );
  });

  test('ends with the warning of the first 7-Zip once the second packed what it was given, as the first could not read some files', async () => {
    const warned = await node(
      [
        '-e',
        "process.stderr.write('WARNINGS for files:\\nlocked.txt : in use\\n'); process.stdout.write('tar'); process.exitCode = 1",
      ],
      { pipeInto: ['-e', 'process.stdin.resume()'] },
    );

    assert.deepStrictEqual(
      [warned.code, warned.errors.includes('locked.txt : in use')],
      [1, true],
    );
  });

  test('bounds buffered progress output while preserving initial warnings and trailing errors when streaming onOutput', async () => {
    const streamed: string[] = [];
    const run = await node(
      [
        '-e',
        [
          "process.stdout.write('Scan WARNINGS for files:\\nlocked.txt : in use\\n----------------\\n');",
          "const chunk = ' 42% 100 + some/file.bin\\r'.repeat(400);",
          'for (let i = 0; i < 120; i++) process.stdout.write(chunk);',
          "process.stdout.write('\\nERROR: disk full\\n');",
        ].join(' '),
      ],
      { onOutput: (text) => streamed.push(text) },
    );

    assert.strictEqual(run.code, 0);
    assert.ok(streamed.join('').length > 1_000_000);
    assert.ok(
      run.output.length <= 300_000,
      `output length was ${run.output.length}`,
    );
    assert.ok(run.output.includes('locked.txt : in use'));
    assert.ok(run.output.includes('ERROR: disk full'));
  });

  test('kills both piped children and waits for both to exit when aborted, when the first fails non-zero, or when spawning fails', async () => {
    const folder = tempFolder('sevenzip-cleanup');
    const firstPidFile = path.join(folder, 'first.pid');
    const lastPidFile = path.join(folder, 'last.pid');
    try {
      const aborting = new AbortController();
      const running = node(
        [
          '-e',
          `require('node:fs').writeFileSync(${JSON.stringify(firstPidFile)}, String(process.pid)); setInterval(() => {}, 1000);`,
        ],
        {
          signal: aborting.signal,
          pipeInto: [
            '-e',
            `require('node:fs').writeFileSync(${JSON.stringify(lastPidFile)}, String(process.pid)); process.stdin.resume(); setInterval(() => {}, 1000);`,
          ],
        },
      );
      const [firstPid, lastPid] = await Promise.all([
        waitPid(firstPidFile),
        waitPid(lastPidFile),
      ]);
      aborting.abort();
      await assert.rejects(running);
      assert.throws(() => process.kill(firstPid, 0));
      assert.throws(() => process.kill(lastPid, 0));

      const hungLastPidFile = path.join(folder, 'hung-last.pid');
      const failedFirst = node(
        [
          '-e',
          `const fs = require('node:fs'); const wait = () => { if (fs.existsSync(${JSON.stringify(hungLastPidFile)}) && fs.readFileSync(${JSON.stringify(hungLastPidFile)}, 'utf8').trim() !== '') { process.stderr.write('ERROR: bad input'); process.exit(2); } setTimeout(wait, 20); }; wait();`,
        ],
        {
          pipeInto: [
            '-e',
            `require('node:fs').writeFileSync(${JSON.stringify(hungLastPidFile)}, String(process.pid)); setInterval(() => {}, 1000);`,
          ],
        },
      );
      const hungLastPid = await waitPid(hungLastPidFile);
      const result = await failedFirst;
      assert.strictEqual(result.code, 2);
      assert.ok(result.errors.includes('ERROR: bad input'));
      assert.throws(() => process.kill(hungLastPid, 0));

      const missing = sevenZipAt(path.join(folder, 'no-such-binary'));
      await assert.rejects(missing(['a'], { pipeInto: ['b'] }));
    } finally {
      removeFolder(folder);
    }
  });
});

suite('sevenZipProgram', () => {
  test('runs 7-Zip from the resources of the packaged app, and from the build folder of the platform otherwise', () => {
    assert.strictEqual(
      sevenZipProgram({
        packaged: true,
        resourcesPath: path.join('app', 'resources'),
        appPath: 'ignored',
        platform: 'win32',
        arch: 'x64',
      }),
      path.join('app', 'resources', '7zip', '7z.exe'),
    );
    assert.strictEqual(
      sevenZipProgram({
        packaged: false,
        resourcesPath: 'ignored',
        appPath: 'repo',
        platform: 'darwin',
        arch: 'arm64',
      }),
      path.join('repo', 'build', '7zip', 'darwin-arm64', '7zz'),
    );
  });
});
