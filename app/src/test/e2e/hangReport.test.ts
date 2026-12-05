import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  bounded,
  debuggerLinesOf,
  debuggerOf,
  framesOf,
  hangStep,
  stepsTaken,
} from './hangReport';

suite('Reporting an app that hung', () => {
  test('names each frame of a page paused by its function, file, line and column counted from 1, as DevTools counts them from 0', () => {
    assert.deepStrictEqual(
      framesOf([
        {
          functionName: 'draw',
          url: 'file:///D:/a/app/out/page/main.js',
          location: { lineNumber: 41, columnNumber: 6 },
        },
        { functionName: '', url: '', location: { lineNumber: 0 } },
      ]),
      ['  at draw main.js:42:7', '  at (anonymous) :1:1'],
    );
  });

  test('takes cdb of the Debugging Tools for Windows from the Windows Kits of either folder of programs, and none where neither has it', () => {
    const kits = String.raw`C:\Program Files (x86)\Windows Kits\10\Debuggers\x64\cdb.exe`;
    const environment = {
      'ProgramFiles(x86)': String.raw`C:\Program Files (x86)`,
      ProgramFiles: String.raw`C:\Program Files`,
    };
    assert.strictEqual(
      debuggerOf(environment, (file) => file === kits),
      kits,
    );
    assert.strictEqual(
      debuggerOf(environment, () => false),
      undefined,
    );
  });

  test('keeps what cdb printed after it read its commands, its modules and stacks, without the scripts it unloaded, and the end of what it printed when it never got that far', () => {
    const printed = [
      'Microsoft (R) Windows Debugger Version 10.0.26100.9457 AMD64',
      '',
      "0:000> cdb: Reading initial command 'lm m electron; ~*k 40; q'",
      'start             end                 module name',
      '  0  Id: 2320.2060 Suspend: 1 Teb: 00000022`d5568000 Unfrozen "CrRendererMain"',
      "JavaScript script unloaded from 'C:/Debuggers/x64/Visualizers/stl.natvis'",
      'quit:',
    ].join('\r\n');
    assert.deepStrictEqual(debuggerLinesOf(printed), [
      'start             end                 module name',
      '  0  Id: 2320.2060 Suspend: 1 Teb: 00000022`d5568000 Unfrozen "CrRendererMain"',
      'quit:',
    ]);
    assert.deepStrictEqual(
      debuggerLinesOf(
        'Cannot debug pid 12, Win32 error 0n87\n\nThe parameter is incorrect.',
      ),
      ['Cannot debug pid 12, Win32 error 0n87', 'The parameter is incorrect.'],
    );
  });

  test('keeps the last 20 steps a test told, each with its time, and forgets them once taken, so a test that hung says what it last did', () => {
    for (let step = 1; step <= 25; step++) {
      hangStep(`step ${step}`);
    }
    const taken = stepsTaken();
    assert.deepStrictEqual(
      taken.map((step) => step.split(' ').slice(1).join(' ')),
      Array.from({ length: 20 }, (_, at) => `step ${at + 6}`),
    );
    assert.ok(
      taken.every(
        (step) => !Number.isNaN(Date.parse(step.split(' ')[0] ?? '')),
      ),
    );
    assert.deepStrictEqual(stepsTaken(), []);
  });

  test('says a question went unanswered rather than waiting on it for ever, as a page that hung answers nothing', async () => {
    assert.strictEqual(
      await bounded(new Promise(() => undefined), 10),
      'no answer',
    );
    assert.strictEqual(await bounded(Promise.resolve(1), 1000), 1);
  });
});
