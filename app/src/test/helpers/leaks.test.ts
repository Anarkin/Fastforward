import * as assert from 'node:assert';
import { act } from 'react';
import { suite, test } from 'vitest';
import { assertNothingLeft, leaksSince, stateNow } from './leaks';

const os = process.getBuiltinModule('node:os');

suite('What a test file leaves behind for the files after it', () => {
  test('is nothing once it put back everything it changed', () => {
    const before = stateNow();
    const { platform } = os;
    Reflect.set(os, 'platform', () => 'plan9');
    Reflect.set(globalThis, 'leftBehind', 1);
    process.env.FASTFORWARD_LEAK_TEST = '1';
    Reflect.set(os, 'platform', platform);
    Reflect.deleteProperty(globalThis, 'leftBehind');
    delete process.env.FASTFORWARD_LEAK_TEST;
    assert.deepStrictEqual(leaksSince(before), []);
  });

  test('names the globals, environment variables, working folder and exports of built-in modules it left changed, as a file sharing its modules with the next one broke that one', () => {
    const before = stateNow();
    const { platform } = os;
    const { setTimeout } = globalThis;
    const folder = process.cwd();
    try {
      Reflect.set(globalThis, 'leftBehind', 1);
      Reflect.set(globalThis, 'setTimeout', () => 0);
      process.env.FASTFORWARD_LEAK_TEST = '1';
      Reflect.set(os, 'platform', () => 'plan9');
      process.chdir(os.tmpdir());
      assert.deepStrictEqual(leaksSince(before), [
        'the global leftBehind',
        'the global setTimeout',
        'the environment variable FASTFORWARD_LEAK_TEST',
        'the working folder',
        'platform of node:os',
      ]);
    } finally {
      Reflect.deleteProperty(globalThis, 'leftBehind');
      Reflect.set(globalThis, 'setTimeout', setTimeout);
      delete process.env.FASTFORWARD_LEAK_TEST;
      Reflect.set(os, 'platform', platform);
      process.chdir(folder);
    }
  });

  test('names a method of the console, the clock or the random numbers it left replaced, as a file that silenced console.error or stopped performance.now hid failures from the files after it, and nothing for one put back', () => {
    const before = stateNow();
    const { error } = console;
    const now: unknown = Reflect.get(performance, 'now');
    const { random } = Math;
    try {
      console.error = () => undefined;
      performance.now = () => 0;
      Math.random = () => 0;
      assert.deepStrictEqual(leaksSince(before), [
        'the console.error',
        'the performance.now',
        'the Math.random',
      ]);
      console.error = error;
      Reflect.set(performance, 'now', now);
      Math.random = random;
      assert.deepStrictEqual(leaksSince(before), []);
    } finally {
      console.error = error;
      Reflect.set(performance, 'now', now);
      Math.random = random;
    }
  });

  test('names an act of React it left open, as an act never awaited held back the updates of every file after it in the worker', async () => {
    const before = stateNow();
    const open = act(async () => {});
    try {
      assert.deepStrictEqual(leaksSince(before), [
        'an act of React, never awaited',
      ]);
    } finally {
      await open;
    }
    assert.deepStrictEqual(leaksSince(before), []);
  });

  test('fails the file that left something changed, naming it, and passes one that put everything back', () => {
    const before = stateNow();
    assert.doesNotThrow(() => assertNothingLeft(before));
    try {
      Reflect.set(globalThis, 'leftBehind', 1);
      assert.throws(
        () => assertNothingLeft(before),
        /This file left changed the global leftBehind/,
      );
    } finally {
      Reflect.deleteProperty(globalThis, 'leftBehind');
    }
  });
});
