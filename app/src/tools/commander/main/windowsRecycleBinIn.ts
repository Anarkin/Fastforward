import type { Koffi } from '../../../lib/main/koffiDefinitions';
import type { BinSummary, BinVolume } from '../shared/bin';
import type { BinEmptyResult } from './binAccess';
import { comIn } from './windowsComIn';

const rbInfoBytes = 24;
const driveRemovable = 2;
const driveFixed = 3;
const emptyFlags = 0x7;
const emptyBinUnexpected = -2147418113;
const formatMessageFromSystem = 0x0000_1000;
const formatMessageIgnoreInserts = 0x0000_0200;
const maxMessageChars = 512;

export interface WindowsRecycleBin {
  readonly query: () => BinSummary;
  readonly empty: () => BinEmptyResult;
}

export interface RecycleBinNative {
  readonly load: (dll: string) => {
    readonly func: (
      signature: string,
    ) => (...args: readonly unknown[]) => unknown;
  };
  readonly inApartment: <T>(apply: () => T) => T;
}

function hexCode(code: number): string {
  return `0x${(code >>> 0).toString(16).toUpperCase()}`;
}

export function recycleBinWith(native: RecycleBinNative): WindowsRecycleBin {
  const { inApartment } = native;
  const kernel32 = native.load('kernel32.dll');
  const shell32 = native.load('shell32.dll');
  const logicalDrives = kernel32.func('uint32_t GetLogicalDrives()');
  const driveType = kernel32.func(
    'uint32_t GetDriveTypeW(const char16_t *rootPath)',
  );
  const formatMessage = kernel32.func(
    'uint32_t FormatMessageW(uint32_t flags, void *source, uint32_t messageId, uint32_t languageId, void *buffer, uint32_t size, void *args)',
  );
  const queryRecycleBin = shell32.func(
    'int32_t SHQueryRecycleBinW(const char16_t *rootPath, void *info)',
  );
  const emptyRecycleBin = shell32.func(
    'int32_t SHEmptyRecycleBinW(void *hwnd, const char16_t *rootPath, uint32_t flags)',
  );

  const errorText = (code: number): string => {
    const buffer = Buffer.alloc(maxMessageChars * 2);
    const chars = Number(
      formatMessage(
        formatMessageFromSystem | formatMessageIgnoreInserts,
        null,
        code >>> 0,
        0,
        buffer,
        maxMessageChars,
        null,
      ),
    );
    const text =
      chars > 0 ? buffer.toString('utf16le', 0, chars * 2).trim() : '';
    return text !== '' ? text : hexCode(code);
  };

  const queryOne = (
    rootPath: string | null,
  ):
    | { readonly ok: true; readonly items: number; readonly bytes: number }
    | { readonly ok: false; readonly code: number } => {
    const info = Buffer.alloc(rbInfoBytes);
    info.writeUInt32LE(rbInfoBytes, 0);
    const result = Number(queryRecycleBin(rootPath, info));
    if (result < 0) {
      return { ok: false, code: result };
    }
    const bytes = Math.max(0, Number(info.readBigInt64LE(8)));
    const items = Math.max(0, Number(info.readBigInt64LE(16)));
    return { ok: true, items, bytes };
  };

  const queryInApartment = (): BinSummary => {
    const total = queryOne(null);
    if (!total.ok) {
      throw new Error(errorText(total.code));
    }
    if (total.items === 0) {
      return { items: 0, bytes: 0, volumes: [] };
    }
    const mask = Number(logicalDrives());
    const fixed: string[] = [];
    const removable: string[] = [];
    for (let index = 0; index < 26; index++) {
      if ((mask & (1 << index)) === 0) {
        continue;
      }
      const root = `${String.fromCharCode(65 + index)}:\\`;
      const kind = Number(driveType(root));
      if (kind === driveFixed) {
        fixed.push(root);
      } else if (kind === driveRemovable) {
        removable.push(root);
      }
    }
    const volumes: BinVolume[] = [];
    let counted = 0;
    const collect = (roots: readonly string[]) => {
      for (const root of roots) {
        const found = queryOne(root);
        if (found.ok && found.items > 0) {
          volumes.push({
            location: root,
            items: found.items,
            bytes: found.bytes,
          });
          counted += found.items;
        }
      }
    };
    collect(fixed);
    if (counted < total.items) {
      collect(removable);
    }
    return { items: total.items, bytes: total.bytes, volumes };
  };

  return {
    query: () => inApartment(queryInApartment),
    empty: () =>
      inApartment(() => {
        const result = Number(emptyRecycleBin(null, null, emptyFlags));
        const succeeded = result >= 0 || result === emptyBinUnexpected;
        let remaining: BinSummary | undefined;
        try {
          remaining = queryInApartment();
        } catch {
          remaining = succeeded
            ? { items: 0, bytes: 0, volumes: [] }
            : undefined;
        }
        return succeeded
          ? { remaining }
          : { remaining, failedReason: errorText(result) };
      }),
  };
}

export function recycleBinIn(native: Koffi): WindowsRecycleBin {
  const { inApartment } = comIn(native);
  return recycleBinWith({
    load: (dll) => {
      const library = native.load(dll);
      return {
        func: (signature) => {
          const fn = library.func(signature);
          return (...args) => {
            const value: unknown = fn(...args);
            return value;
          };
        },
      };
    },
    inApartment,
  });
}
