import * as assert from 'node:assert';
import koffi from 'koffi';
import { suite, test } from 'vitest';
import {
  windowsNudge,
  type WindowsAwakeKoffi,
} from '../../../../../tools/awake/main/windows';

function fakeWindowsKoffi(results: readonly number[]) {
  const loaded: string[] = [];
  const structs: {
    readonly name: string;
    readonly fields: Record<string, string>;
  }[] = [];
  const calls: unknown[][] = [];
  const types = new Map<string, { readonly name: string }>();
  let index = 0;

  const native: WindowsAwakeKoffi = {
    type: (name) => {
      const found = types.get(name);
      if (found === undefined) {
        throw new Error(`unknown type ${name}`);
      }
      return found;
    },
    struct: (name, fields) => {
      const made = { name };
      types.set(name, made);
      structs.push({ name, fields });
      return made;
    },
    sizeof: () => 40,
    load: (library) => {
      loaded.push(library);
      return {
        func: () => ({
          async: (...args: unknown[]) => {
            const done = args.at(-1);
            calls.push(args.slice(0, -1));
            const result = results[index++] ?? 0;
            if (typeof done === 'function') {
              done(null, result);
            }
          },
        }),
      };
    },
  };

  return { native, loaded, structs, calls };
}

suite('Awake on Windows', () => {
  test('lazily loads user32 SendInput with a zero-move MOUSEINPUT and reports success', async () => {
    const fake = fakeWindowsKoffi([1, 0]);
    const nudge = windowsNudge(fake.native);
    assert.deepStrictEqual(fake.loaded, []);

    assert.strictEqual(await nudge(), true);
    assert.strictEqual(await nudge(), false);
    assert.deepStrictEqual(fake.loaded, ['user32.dll']);
    assert.deepStrictEqual(
      fake.structs.map(({ name }) => name),
      ['AwakeMouseInput', 'AwakeInput'],
    );
    assert.deepStrictEqual(fake.structs[0]?.fields, {
      dx: 'int32_t',
      dy: 'int32_t',
      mouseData: 'uint32_t',
      dwFlags: 'uint32_t',
      time: 'uint32_t',
      dwExtraInfo: 'uintptr_t',
    });
    assert.deepStrictEqual(fake.calls, [
      [
        1,
        {
          type: 0,
          mi: {
            dx: 0,
            dy: 0,
            mouseData: 0,
            dwFlags: 0x0001,
            time: 0,
            dwExtraInfo: 0,
          },
        },
        40,
      ],
      [
        1,
        {
          type: 0,
          mi: {
            dx: 0,
            dy: 0,
            mouseData: 0,
            dwFlags: 0x0001,
            time: 0,
            dwExtraInfo: 0,
          },
        },
        40,
      ],
    ]);
  });

  test.runIf(process.platform === 'win32')(
    'loads user32 SendInput with the 40-byte Win32 x64 INPUT layout without moving the mouse',
    async () => {
      const asked: unknown[][] = [];
      const ok = await windowsNudge({
        type: (name) => koffi.type(name),
        struct: (name, fields) => koffi.struct(name, fields),
        sizeof: (type) => koffi.sizeof(type),
        load: (library) => {
          const handle = koffi.load(library);
          return {
            func: (signature) => {
              assert.strictEqual(
                typeof handle.func(signature).async,
                'function',
              );
              return {
                async: (...args: unknown[]) => {
                  const done = args.at(-1);
                  asked.push(args.slice(0, -1));
                  if (typeof done === 'function') {
                    done(null, 1);
                  }
                },
              };
            },
          };
        },
      })();
      const mouseInput = koffi.type('AwakeMouseInput');
      const input = koffi.type('AwakeInput');
      assert.strictEqual(ok, true);
      assert.deepStrictEqual(
        asked.map(([count, , size]) => [count, size]),
        [[1, 40]],
      );
      assert.strictEqual(mouseInput.size, 32);
      assert.ok(mouseInput.members !== undefined);
      assert.deepStrictEqual(
        Object.fromEntries(
          Object.entries(mouseInput.members).map(([name, member]) => [
            name,
            member.offset,
          ]),
        ),
        {
          dx: 0,
          dy: 4,
          mouseData: 8,
          dwFlags: 12,
          time: 16,
          dwExtraInfo: 24,
        },
      );
      assert.strictEqual(input.size, 40);
      assert.ok(input.members !== undefined);
      assert.deepStrictEqual(
        Object.fromEntries(
          Object.entries(input.members).map(([name, member]) => [
            name,
            member.offset,
          ]),
        ),
        { type: 0, mi: 8 },
      );
    },
  );
});
