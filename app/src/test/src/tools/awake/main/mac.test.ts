import * as assert from 'node:assert';
import koffi from 'koffi';
import { suite, test } from 'vitest';
import {
  macNudge,
  type MacAwakeKoffi,
} from '../../../../../tools/awake/main/mac';

interface MacStubOptions {
  readonly probe?: unknown;
  readonly location?: unknown;
  readonly move?: unknown;
  readonly locationError?: Error;
  readonly postError?: Error;
}

function fakeMacKoffi(options: MacStubOptions = {}) {
  const loaded: string[] = [];
  const calls: { readonly fn: string; readonly args: readonly unknown[] }[] =
    [];
  const types = new Map<string, { readonly name: string }>();
  const probe = 'probe' in options ? options.probe : { id: 'probe' };
  const location =
    'location' in options ? options.location : { x: 120.5, y: 340 };
  const move = 'move' in options ? options.move : { id: 'move' };

  const asyncFn = (
    name: string,
    answer: () => { readonly error?: Error; readonly value?: unknown },
  ) => ({
    async: (...args: unknown[]) => {
      const done = args.at(-1);
      calls.push({ fn: name, args: args.slice(0, -1) });
      const { error, value } = answer();
      if (typeof done === 'function') {
        done(error ?? null, value);
      }
    },
  });

  const native: MacAwakeKoffi = {
    type: (name) => {
      const found = types.get(name);
      if (found === undefined) {
        throw new Error(`unknown type ${name}`);
      }
      return found;
    },
    struct: (name) => {
      const made = { name };
      types.set(name, made);
      return made;
    },
    load: (library) => {
      loaded.push(library);
      return {
        func: (signature) => {
          if (signature.includes('CGEventCreate(')) {
            return asyncFn('CGEventCreate', () => ({ value: probe }));
          }
          if (signature.includes('CGEventGetLocation(')) {
            return asyncFn('CGEventGetLocation', () =>
              options.locationError === undefined
                ? { value: location }
                : { error: options.locationError },
            );
          }
          if (signature.includes('CGEventCreateMouseEvent(')) {
            return asyncFn('CGEventCreateMouseEvent', () => ({ value: move }));
          }
          if (signature.includes('CGEventPost(')) {
            return asyncFn('CGEventPost', () =>
              options.postError === undefined
                ? { value: undefined }
                : { error: options.postError },
            );
          }
          return asyncFn('CFRelease', () => ({ value: undefined }));
        },
      };
    },
  };

  return { native, loaded, calls, probe, move };
}

suite('Awake on macOS', () => {
  test('reads cursor position, posts a same-position mouse-moved event to HID tap, and releases both events', async () => {
    const fake = fakeMacKoffi();
    const nudge = macNudge(fake.native);
    assert.deepStrictEqual(fake.loaded, []);

    assert.strictEqual(await nudge(), true);
    assert.strictEqual(await nudge(), true);
    assert.deepStrictEqual(fake.loaded, [
      '/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics',
      '/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation',
    ]);
    assert.deepStrictEqual(fake.calls.slice(0, 6), [
      { fn: 'CGEventCreate', args: [null] },
      { fn: 'CGEventGetLocation', args: [fake.probe] },
      { fn: 'CFRelease', args: [fake.probe] },
      {
        fn: 'CGEventCreateMouseEvent',
        args: [null, 5, { x: 120.5, y: 340 }, 0],
      },
      { fn: 'CGEventPost', args: [0, fake.move] },
      { fn: 'CFRelease', args: [fake.move] },
    ]);
    assert.strictEqual(fake.calls.length, 12);
  });

  test('returns false and releases probe when cursor location is malformed or non-finite', async () => {
    for (const badLocation of [
      null,
      { x: Number.NaN, y: 10 },
      { x: 10, y: Number.POSITIVE_INFINITY },
      { x: '10', y: 20 },
    ]) {
      const fake = fakeMacKoffi({ location: badLocation });
      assert.strictEqual(await macNudge(fake.native)(), false);
      assert.deepStrictEqual(
        fake.calls.map(({ fn }) => fn),
        ['CGEventCreate', 'CGEventGetLocation', 'CFRelease'],
      );
    }
  });

  test('returns false when event creation returns null and still releases the probe event', async () => {
    const noProbe = fakeMacKoffi({ probe: null });
    assert.strictEqual(await macNudge(noProbe.native)(), false);
    assert.deepStrictEqual(
      noProbe.calls.map(({ fn }) => fn),
      ['CGEventCreate'],
    );

    const noMove = fakeMacKoffi({ move: null });
    assert.strictEqual(await macNudge(noMove.native)(), false);
    assert.deepStrictEqual(
      noMove.calls.map(({ fn }) => fn),
      [
        'CGEventCreate',
        'CGEventGetLocation',
        'CFRelease',
        'CGEventCreateMouseEvent',
      ],
    );
  });

  test('releases events even when reading location or posting throws', async () => {
    const failedLocation = fakeMacKoffi({
      locationError: new Error('location failed'),
    });
    await assert.rejects(macNudge(failedLocation.native)(), /location failed/);
    assert.deepStrictEqual(
      failedLocation.calls.map(({ fn }) => fn),
      ['CGEventCreate', 'CGEventGetLocation', 'CFRelease'],
    );

    const failedPost = fakeMacKoffi({
      postError: new Error('post failed'),
    });
    await assert.rejects(macNudge(failedPost.native)(), /post failed/);
    assert.deepStrictEqual(
      failedPost.calls.map(({ fn }) => fn),
      [
        'CGEventCreate',
        'CGEventGetLocation',
        'CFRelease',
        'CGEventCreateMouseEvent',
        'CGEventPost',
        'CFRelease',
      ],
    );
  });

  test.runIf(process.platform === 'darwin')(
    'loads CoreGraphics and CoreFoundation with the 16-byte CGPoint layout without posting a live HID event',
    async () => {
      const posted: unknown[][] = [];
      const native: MacAwakeKoffi = {
        type: (name) => koffi.type(name),
        struct: (name, fields) => koffi.struct(name, fields),
        load: (library) => {
          const handle = koffi.load(library);
          return {
            func: (signature) => {
              const bound = handle.func(signature);
              if (!signature.includes('CGEventPost(')) {
                return bound;
              }
              return {
                async: (...args: unknown[]) => {
                  const done = args.at(-1);
                  posted.push(args.slice(0, -1));
                  if (typeof done === 'function') {
                    done(null, undefined);
                  }
                },
              };
            },
          };
        },
      };
      const ok = await macNudge(native)();
      const point = koffi.type('AwakePoint');
      assert.strictEqual(typeof ok, 'boolean');
      assert.strictEqual(point.size, 16);
      assert.ok(point.members !== undefined);
      assert.deepStrictEqual(
        Object.fromEntries(
          Object.entries(point.members).map(([name, member]) => [
            name,
            member.offset,
          ]),
        ),
        { x: 0, y: 8 },
      );
      if (ok) {
        assert.strictEqual(posted.length, 1);
        assert.strictEqual(posted[0]?.[0], 0);
      }
    },
  );
});
