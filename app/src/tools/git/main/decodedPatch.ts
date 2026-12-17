import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import {
  decodedText,
  type DecodedText,
} from '../../../components/encodings/main/encodingDetection';

export interface PatchSides {
  readonly blobsOf: (
    ids: readonly string[],
  ) => Promise<ReadonlyMap<string, Buffer>>;
  readonly fileOf: (path: string) => Promise<Buffer | undefined>;
  readonly hunksOf: (old: string, changed: string) => Promise<string>;
  readonly codePage: TextEncoding;
  readonly diskSide?: 'old' | 'new';
  readonly omitEmpty?: boolean;
}

const sectionStart = 'diff --git ';

const unread = '�';

const binaryLine =
  /^Binary files (?:([ab]\/)(.+)|\/dev\/null) and (?:([ab]\/)(.+)|\/dev\/null) differ$/u;

const indexLine = /^index ([0-9a-f]+)\.\.([0-9a-f]+)/u;

const absent = /^0+$/u;

export function mayNeedDecoding(patch: string): boolean {
  return (
    patch.includes('\nBinary files ') ||
    patch.startsWith('Binary files ') ||
    patch.includes(unread)
  );
}

function sectionsOf(patch: string): string[] {
  const sections: string[] = [];
  let start = 0;
  for (
    let next = patch.indexOf(`\n${sectionStart}`);
    next !== -1;
    next = patch.indexOf(`\n${sectionStart}`, next + 1)
  ) {
    sections.push(patch.slice(start, next + 1));
    start = next + 1;
  }
  sections.push(patch.slice(start));
  return sections;
}

interface PatchSide {
  readonly id: string;
  readonly path: string;
  readonly prefix: string;
}

interface Sides {
  readonly old?: PatchSide;
  readonly new?: PatchSide;
  readonly headerEnd: number;
}

function prefixedPathOf(
  line: string,
  marker: string,
): { readonly prefix: string; readonly path: string } | undefined {
  for (const prefix of ['a/', 'b/']) {
    if (line.startsWith(`${marker}${prefix}`)) {
      return {
        prefix,
        path: line.slice(marker.length + prefix.length).replace(/\t$/u, ''),
      };
    }
  }
  return undefined;
}

function sidesOf(lines: readonly string[]): Sides | undefined {
  const headerEnd = lines.findIndex(
    (line) => line.startsWith('--- ') || line.startsWith('Binary files '),
  );
  if (headerEnd === -1) {
    return undefined;
  }
  const ids = lines
    .slice(0, headerEnd)
    .map((line) => indexLine.exec(line))
    .find((found) => found !== null);
  if (ids === undefined) {
    return undefined;
  }
  const binary = binaryLine.exec(lines[headerEnd] ?? '');
  const oldTarget =
    binary === null
      ? prefixedPathOf(lines[headerEnd] ?? '', '--- ')
      : binary[1] !== undefined && binary[2] !== undefined
        ? { prefix: binary[1], path: binary[2] }
        : undefined;
  const newTarget =
    binary === null
      ? prefixedPathOf(lines[headerEnd + 1] ?? '', '+++ ')
      : binary[3] !== undefined && binary[4] !== undefined
        ? { prefix: binary[3], path: binary[4] }
        : undefined;
  const [, oldId = '', newId = ''] = ids;
  const side = (
    id: string,
    target: { readonly prefix: string; readonly path: string } | undefined,
  ) =>
    absent.test(id) || target === undefined || target.path.startsWith('"')
      ? undefined
      : { id, ...target };
  const old = side(oldId, oldTarget);
  const changed = side(newId, newTarget);
  if (
    (old === undefined && !absent.test(oldId)) ||
    (changed === undefined && !absent.test(newId))
  ) {
    return undefined;
  }
  return {
    ...(old !== undefined && { old }),
    ...(changed !== undefined && { new: changed }),
    headerEnd,
  };
}

const metadataLine = /^(?:old mode |new mode |rename |copy )/u;

const plainUtf8 = (decoded: DecodedText | undefined) =>
  decoded === undefined || (decoded.encoding === 'utf-8' && !decoded.bom);

function hunksIn(diffed: string): string {
  if (diffed.startsWith('@@')) {
    return diffed;
  }
  const at = diffed.indexOf('\n@@');
  return at === -1 ? '' : diffed.slice(at + 1);
}

interface Candidate {
  readonly section: string;
  readonly lines: readonly string[];
  readonly sides: Sides | undefined;
}

async function decodedSection(
  { section, lines, sides }: Candidate,
  blobs: ReadonlyMap<string, Buffer>,
  read: PatchSides,
): Promise<string> {
  if (sides === undefined) {
    return section;
  }
  const diskSide = read.diskSide ?? 'new';
  const decode = async (
    side: Sides['old'],
    which: 'old' | 'new',
  ): Promise<DecodedText | null | undefined> => {
    if (side === undefined) {
      return null;
    }
    const bytes =
      blobs.get(side.id) ??
      (which === diskSide ? await read.fileOf(side.path) : undefined);
    return bytes === undefined ? undefined : decodedText(bytes, read.codePage);
  };
  const [old, changed] = await Promise.all([
    decode(sides.old, 'old'),
    decode(sides.new, 'new'),
  ]);
  if (
    old === undefined ||
    changed === undefined ||
    (old === null && changed === null) ||
    (plainUtf8(old ?? undefined) && plainUtf8(changed ?? undefined))
  ) {
    return section;
  }
  const encoding = (old ?? changed)?.encoding;
  const hunks = hunksIn(
    await read.hunksOf(old?.text ?? '', changed?.text ?? ''),
  );
  if (
    read.omitEmpty &&
    hunks === '' &&
    sides.old !== undefined &&
    sides.new !== undefined &&
    old?.encoding === changed?.encoding &&
    old?.bom === changed?.bom &&
    !lines.slice(0, sides.headerEnd).some((line) => metadataLine.test(line))
  ) {
    return '';
  }
  const ending = section.endsWith('\n') ? '\n' : '';
  return (
    [
      ...lines.slice(0, sides.headerEnd),
      `encoding ${old?.encoding ?? encoding} ${changed?.encoding ?? encoding}`,
      sides.old === undefined
        ? '--- /dev/null'
        : `--- ${sides.old.prefix}${sides.old.path}`,
      sides.new === undefined
        ? '+++ /dev/null'
        : `+++ ${sides.new.prefix}${sides.new.path}`,
      ...(hunks === '' ? [] : [hunks.replace(/\n$/u, '')]),
    ].join('\n') + ending
  );
}

export async function decodedPatch(
  patch: string,
  read: PatchSides,
): Promise<string> {
  if (!mayNeedDecoding(patch)) {
    return patch;
  }
  const candidates = sectionsOf(patch).map((section): Candidate => {
    if (
      !section.includes('\nBinary files ') &&
      !section.startsWith('Binary files ') &&
      !section.includes(unread)
    ) {
      return { section, lines: [], sides: undefined };
    }
    const lines = section.split('\n');
    return { section, lines, sides: sidesOf(lines) };
  });
  const blobs = await read.blobsOf([
    ...new Set(
      candidates.flatMap(({ sides }) =>
        [sides?.old?.id, sides?.new?.id].filter((id) => id !== undefined),
      ),
    ),
  ]);
  const decoded = await Promise.all(
    candidates.map((candidate) => decodedSection(candidate, blobs, read)),
  );
  return decoded.join('');
}
