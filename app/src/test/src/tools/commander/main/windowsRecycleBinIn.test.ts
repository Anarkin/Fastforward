import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  recycleBinWith,
  type RecycleBinNative,
} from '../../../../../tools/commander/main/windowsRecycleBinIn';

interface FakeDrive {
  readonly type: number;
  readonly items?: number;
  readonly bytes?: number;
  readonly queryCode?: number;
}

function fakeNative({
  drives,
  total,
  emptyCode = 0,
  onEmpty,
  messages = {},
}: {
  readonly drives: Readonly<Record<string, FakeDrive>>;
  readonly total: {
    readonly items?: number;
    readonly bytes?: number;
    readonly code?: number;
  };
  readonly emptyCode?: number;
  readonly onEmpty?: () => void;
  readonly messages?: Readonly<Record<number, string>>;
}) {
  const events: string[] = [];
  let comDepth = 0;
  let mask = 0;
  for (const letter of Object.keys(drives)) {
    const code = letter.toUpperCase().charCodeAt(0) - 65;
    if (code >= 0 && code < 26) {
      mask |= 1 << code;
    }
  }
  const native: RecycleBinNative = {
    inApartment: (apply) => {
      comDepth += 1;
      events.push(`coInit:${comDepth}`);
      try {
        return apply();
      } finally {
        comDepth -= 1;
        events.push(`coUninit:${comDepth}`);
      }
    },
    load: (dll) => ({
      func: (sig) => {
        if (dll === 'kernel32.dll' && sig.includes('GetLogicalDrives')) {
          return () => mask;
        }
        if (dll === 'kernel32.dll' && sig.includes('GetDriveTypeW')) {
          return (root) => {
            assert.ok(typeof root === 'string');
            return drives[root.charAt(0).toUpperCase()]?.type ?? 1;
          };
        }
        if (dll === 'kernel32.dll' && sig.includes('FormatMessageW')) {
          return (_flags, _source, code, _lang, buffer) => {
            assert.ok(typeof code === 'number');
            assert.ok(Buffer.isBuffer(buffer));
            const text = messages[code];
            if (text === undefined) {
              return 0;
            }
            buffer.write(`${text}\r\n`, 'utf16le');
            return text.length + 2;
          };
        }
        if (dll === 'shell32.dll' && sig.includes('SHQueryRecycleBinW')) {
          return (root, info) => {
            assert.ok(root === null || typeof root === 'string');
            assert.ok(Buffer.isBuffer(info));
            assert.strictEqual(info.length, 24);
            assert.strictEqual(info.readUInt32LE(0), 24);
            events.push(`query:${root ?? 'ALL'}`);
            if (root === null) {
              if ((total.code ?? 0) < 0) {
                return total.code;
              }
              info.writeBigInt64LE(BigInt(total.bytes ?? 0), 8);
              info.writeBigInt64LE(BigInt(total.items ?? 0), 16);
              return 0;
            }
            const entry = drives[root.charAt(0).toUpperCase()];
            if (entry === undefined || (entry.queryCode ?? 0) < 0) {
              return entry?.queryCode ?? -2147467259;
            }
            info.writeBigInt64LE(BigInt(entry.bytes ?? 0), 8);
            info.writeBigInt64LE(BigInt(entry.items ?? 0), 16);
            return 0;
          };
        }
        if (dll === 'shell32.dll' && sig.includes('SHEmptyRecycleBinW')) {
          return (hwnd, root, flags) => {
            assert.strictEqual(hwnd, null);
            assert.strictEqual(root, null);
            assert.strictEqual(flags, 0x7);
            events.push('empty');
            onEmpty?.();
            return emptyCode;
          };
        }
        throw new Error(`Unexpected call: ${dll} ${sig}`);
      },
    }),
  };
  return { native, events };
}

suite('Windows Recycle Bin native calls', () => {
  test('queries total first and skips per-drive queries when already empty', () => {
    const { native, events } = fakeNative({
      drives: {
        C: { type: 3, items: 0, bytes: 0 },
        Z: { type: 4, items: 9, bytes: 99 },
      },
      total: { items: 0, bytes: 0 },
    });
    const bin = recycleBinWith(native);
    assert.deepStrictEqual(bin.query(), { items: 0, bytes: 0, volumes: [] });
    assert.deepStrictEqual(events, ['coInit:1', 'query:ALL', 'coUninit:0']);
  });

  test('breaks down fixed drives while skipping network and CD-ROM drives, and only checks removable drives if items remain unaccounted for', () => {
    const { native, events } = fakeNative({
      drives: {
        C: { type: 3, items: 10, bytes: 3_000 },
        D: { type: 3, items: 0, bytes: 0 },
        E: { type: 2, items: 2, bytes: 500 },
        F: { type: 5, items: 99, bytes: 99 },
        Z: { type: 4, items: 99, bytes: 99 },
      },
      total: { items: 12, bytes: 3_500 },
    });
    const bin = recycleBinWith(native);
    assert.deepStrictEqual(bin.query(), {
      items: 12,
      bytes: 3_500,
      volumes: [
        { location: 'C:\\', items: 10, bytes: 3_000 },
        { location: 'E:\\', items: 2, bytes: 500 },
      ],
    });
    assert.deepStrictEqual(events, [
      'coInit:1',
      'query:ALL',
      'query:C:\\',
      'query:D:\\',
      'query:E:\\',
      'coUninit:0',
    ]);
  });

  test('skips removable drives when fixed drives already account for every item', () => {
    const { native, events } = fakeNative({
      drives: {
        C: { type: 3, items: 4, bytes: 1024 },
        E: { type: 2, items: 0, bytes: 0 },
      },
      total: { items: 4, bytes: 1024 },
    });
    const bin = recycleBinWith(native);
    assert.deepStrictEqual(bin.query(), {
      items: 4,
      bytes: 1024,
      volumes: [{ location: 'C:\\', items: 4, bytes: 1024 }],
    });
    assert.ok(!events.includes('query:E:\\'));
  });

  test('empties silently and treats E_UNEXPECTED (already empty) as success', () => {
    const state = { items: 3, bytes: 400 };
    const { native } = fakeNative({
      drives: { C: { type: 3, items: 3, bytes: 400 } },
      total: state,
      onEmpty: () => {
        state.items = 0;
        state.bytes = 0;
      },
    });
    assert.deepStrictEqual(recycleBinWith(native).empty(), {
      remaining: { items: 0, bytes: 0, volumes: [] },
    });

    const alreadyEmpty = fakeNative({
      drives: {},
      total: { items: 0, bytes: 0 },
      emptyCode: -2147418113,
    });
    assert.deepStrictEqual(recycleBinWith(alreadyEmpty.native).empty(), {
      remaining: { items: 0, bytes: 0, volumes: [] },
    });
  });

  test('formats Win32 failure messages or falls back to hex HRESULTs on empty or query failure', () => {
    const sharingViolation = 0x8007_0020 | 0;
    const failedEmpty = fakeNative({
      drives: { C: { type: 3, items: 1, bytes: 512 } },
      total: { items: 1, bytes: 512 },
      emptyCode: sharingViolation,
      messages: {
        [sharingViolation >>> 0]:
          'The process cannot access the file because it is being used by another process.',
      },
    });
    assert.deepStrictEqual(recycleBinWith(failedEmpty.native).empty(), {
      remaining: {
        items: 1,
        bytes: 512,
        volumes: [{ location: 'C:\\', items: 1, bytes: 512 }],
      },
      failedReason:
        'The process cannot access the file because it is being used by another process.',
    });

    const failedQuery = fakeNative({
      drives: {},
      total: { code: -2147467259 },
    });
    assert.throws(
      () => recycleBinWith(failedQuery.native).query(),
      /0x80004005/,
    );

    const bothFailed = fakeNative({
      drives: {},
      total: { code: -2147467259 },
      emptyCode: sharingViolation,
      messages: {
        [sharingViolation >>> 0]: 'Sharing violation',
      },
    });
    assert.deepStrictEqual(recycleBinWith(bothFailed.native).empty(), {
      remaining: undefined,
      failedReason: 'Sharing violation',
    });
  });
});
