const lf = 0x0a;
const cr = 0x0d;
const tab = 0x09;
const space = 0x20;
const plus = 0x2b;
const minus = 0x2d;
const backslash = 0x5c;

const noNewlineMarker = Buffer.from('\\ No newline at end of file');
const lfBuf = Buffer.from([lf]);
const crBuf = Buffer.from([cr]);
const hunkHeader = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;
const indexHeader = /^index ([0-9a-f]+)\.\.([0-9a-f]+)/;
const nonRegularModeHeader =
  /^(?:index [0-9a-f]+\.\.[0-9a-f]+ |(?:old|new|deleted file|new file) mode )(?:120000|160000)$/;
const zeroHash = /^0+$/;

export interface LineSelection {
  readonly removed: ReadonlySet<number>;
  readonly added: ReadonlySet<number>;
}

export interface PatchBlobs {
  readonly old: string | undefined;
  readonly new: string | undefined;
}

interface HunkEntry {
  readonly kind: 'context' | 'removed' | 'added';
  readonly body: Buffer;
  readonly oldLine: number | undefined;
  readonly newLine: number | undefined;
  noNewline: boolean;
}

interface ParsedHunk {
  readonly oldStart: number;
  readonly oldCount: number;
  readonly newStart: number;
  readonly newCount: number;
  readonly entries: HunkEntry[];
}

interface EmittedEntry {
  readonly kind: 'context' | 'removed' | 'added';
  readonly body: Buffer;
  readonly noNewline: boolean;
}

function splitBufferLines(raw: Buffer): Buffer[] {
  const lines: Buffer[] = [];
  let start = 0;
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === lf) {
      lines.push(raw.subarray(start, i));
      start = i + 1;
    }
  }
  if (start < raw.length) {
    lines.push(raw.subarray(start));
  }
  return lines;
}

function lineText(line: Buffer): string {
  const end =
    line.length > 0 && line[line.length - 1] === cr
      ? line.length - 1
      : line.length;
  return line.subarray(0, end).toString('utf8');
}

function prefixedLine(marker: number, body: Buffer): Buffer {
  const out = Buffer.allocUnsafe(1 + body.length);
  out[0] = marker;
  body.copy(out, 1);
  return out;
}

function markerOf(kind: EmittedEntry['kind']): number {
  return kind === 'context' ? space : kind === 'removed' ? minus : plus;
}

export function patchBlobs(rawPatch: Buffer): PatchBlobs | undefined {
  for (const line of splitBufferLines(rawPatch)) {
    const text = lineText(line);
    if (text.startsWith('@@')) {
      return undefined;
    }
    const match = indexHeader.exec(text);
    if (match !== null) {
      const [, oldId = '', newId = ''] = match;
      return {
        old: zeroHash.test(oldId) ? undefined : oldId,
        new: zeroHash.test(newId) ? undefined : newId,
      };
    }
  }
  return undefined;
}

function parseRawPatch(rawPatch: Buffer): {
  readonly header: Buffer[];
  readonly hunks: ParsedHunk[];
  readonly binary: boolean;
  readonly multiSection: boolean;
} {
  const lines = splitBufferLines(rawPatch);
  const header: Buffer[] = [];
  const hunks: ParsedHunk[] = [];
  let current: ParsedHunk | undefined;
  let oldLine = 0;
  let newLine = 0;
  let binary = false;
  let sections = 0;
  let multiSection = false;

  for (const line of lines) {
    if (current === undefined) {
      const text = lineText(line);
      if (text.startsWith('diff --git ')) {
        sections++;
        if (sections > 1) {
          multiSection = true;
          break;
        }
      }
      if (text.startsWith('Binary files ')) {
        binary = true;
      }
      const match = hunkHeader.exec(text);
      if (match !== null) {
        oldLine = Number(match[1]);
        newLine = Number(match[3]);
        current = {
          oldStart: oldLine,
          oldCount: match[2] === undefined ? 1 : Number(match[2]),
          newStart: newLine,
          newCount: match[4] === undefined ? 1 : Number(match[4]),
          entries: [],
        };
        hunks.push(current);
      } else {
        header.push(line);
      }
      continue;
    }
    const first = line[0];
    if (first === space) {
      current.entries.push({
        kind: 'context',
        body: line.subarray(1),
        oldLine: oldLine++,
        newLine: newLine++,
        noNewline: false,
      });
    } else if (first === minus) {
      current.entries.push({
        kind: 'removed',
        body: line.subarray(1),
        oldLine: oldLine++,
        newLine: undefined,
        noNewline: false,
      });
    } else if (first === plus) {
      current.entries.push({
        kind: 'added',
        body: line.subarray(1),
        oldLine: undefined,
        newLine: newLine++,
        noNewline: false,
      });
    } else if (first === backslash) {
      const last = current.entries.at(-1);
      if (last !== undefined) {
        last.noNewline = true;
      }
    } else {
      const text = lineText(line);
      if (text.startsWith('diff --git ')) {
        multiSection = true;
        break;
      }
      const match = hunkHeader.exec(text);
      if (match !== null) {
        oldLine = Number(match[1]);
        newLine = Number(match[3]);
        current = {
          oldStart: oldLine,
          oldCount: match[2] === undefined ? 1 : Number(match[2]),
          newStart: newLine,
          newCount: match[4] === undefined ? 1 : Number(match[4]),
          entries: [],
        };
        hunks.push(current);
      }
    }
  }
  return { header, hunks, binary, multiSection };
}

function usesCrlf(
  entries: readonly { readonly body: Buffer; readonly noNewline: boolean }[],
): boolean | undefined {
  let hasCr = false;
  let hasLf = false;
  for (const entry of entries) {
    if (entry.noNewline) {
      continue;
    }
    if (entry.body.length > 0 && entry.body[entry.body.length - 1] === cr) {
      hasCr = true;
    } else {
      hasLf = true;
    }
  }
  if (hasCr && !hasLf) {
    return true;
  }
  return hasLf ? false : undefined;
}

function terminated(body: Buffer, crlf: boolean): Buffer {
  return crlf && (body.length === 0 || body[body.length - 1] !== cr)
    ? Buffer.concat([body, crBuf])
    : body;
}

function normalizeNoNewlines(
  entries: readonly EmittedEntry[],
  crlf: boolean,
): EmittedEntry[] {
  const out: EmittedEntry[] = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry.noNewline) {
      out.push(entry);
      continue;
    }
    let hasLaterOld = false;
    let hasLaterNew = false;
    for (let j = i + 1; j < entries.length; j++) {
      const later = entries[j].kind;
      if (later === 'context') {
        hasLaterOld = true;
        hasLaterNew = true;
        break;
      }
      if (later === 'removed') {
        hasLaterOld = true;
      } else {
        hasLaterNew = true;
      }
    }
    if (entry.kind === 'context') {
      if (!hasLaterOld && hasLaterNew) {
        out.push({ kind: 'removed', body: entry.body, noNewline: true });
        out.push({
          kind: 'added',
          body: terminated(entry.body, crlf),
          noNewline: false,
        });
      } else if (hasLaterOld && !hasLaterNew) {
        out.push({
          kind: 'removed',
          body: terminated(entry.body, crlf),
          noNewline: false,
        });
        out.push({ kind: 'added', body: entry.body, noNewline: true });
      } else {
        const noNewline = !hasLaterOld && !hasLaterNew;
        out.push({
          ...entry,
          body: noNewline ? entry.body : terminated(entry.body, crlf),
          noNewline,
        });
      }
    } else if (entry.kind === 'removed') {
      const noNewline = !hasLaterOld;
      out.push({
        ...entry,
        body: noNewline ? entry.body : terminated(entry.body, crlf),
        noNewline,
      });
    } else {
      const noNewline = !hasLaterNew;
      out.push({
        ...entry,
        body: noNewline ? entry.body : terminated(entry.body, crlf),
        noNewline,
      });
    }
  }
  return out;
}

function emitChangeBlock(
  removed: readonly HunkEntry[],
  added: readonly HunkEntry[],
  selection: LineSelection,
  reverse: boolean,
): { readonly entries: EmittedEntry[]; readonly changed: boolean } {
  const isRemovedSelected = (entry: HunkEntry) =>
    entry.oldLine !== undefined && selection.removed.has(entry.oldLine);
  const isAddedSelected = (entry: HunkEntry) =>
    entry.newLine !== undefined && selection.added.has(entry.newLine);

  const selectedRemoved = removed.filter(isRemovedSelected);
  const selectedAdded = added.filter(isAddedSelected);
  if (selectedRemoved.length === 0 && selectedAdded.length === 0) {
    return {
      changed: false,
      entries: (reverse ? added : removed).map((entry) => ({
        kind: 'context',
        body: entry.body,
        noNewline: entry.noNewline,
      })),
    };
  }

  const out: EmittedEntry[] = [];
  if (!reverse) {
    const runs: {
      readonly kind: 'selected' | 'context';
      readonly items: HunkEntry[];
    }[] = [];
    for (const entry of removed) {
      const kind = isRemovedSelected(entry) ? 'selected' : 'context';
      const last = runs.at(-1);
      if (last?.kind === kind) {
        last.items.push(entry);
      } else {
        runs.push({ kind, items: [entry] });
      }
    }
    const selectedRuns = runs.filter((run) => run.kind === 'selected').length;
    if (selectedRuns === 0) {
      const atSlot = new Map<number, HunkEntry[]>();
      added.forEach((entry, index) => {
        if (isAddedSelected(entry)) {
          const slot = Math.min(index, removed.length);
          const bucket = atSlot.get(slot) ?? [];
          bucket.push(entry);
          atSlot.set(slot, bucket);
        }
      });
      for (let i = 0; i <= removed.length; i++) {
        for (const add of atSlot.get(i) ?? []) {
          out.push({
            kind: 'added',
            body: add.body,
            noNewline: add.noNewline,
          });
        }
        const rem = removed[i];
        if (rem !== undefined) {
          out.push({
            kind: 'context',
            body: rem.body,
            noNewline: rem.noNewline,
          });
        }
      }
      return { changed: true, entries: out };
    }
    let addedCursor = 0;
    let seenSelected = 0;
    for (const run of runs) {
      if (run.kind === 'context') {
        for (const entry of run.items) {
          out.push({
            kind: 'context',
            body: entry.body,
            noNewline: entry.noNewline,
          });
        }
        continue;
      }
      seenSelected++;
      for (const entry of run.items) {
        out.push({
          kind: 'removed',
          body: entry.body,
          noNewline: entry.noNewline,
        });
      }
      const take =
        seenSelected === selectedRuns
          ? selectedAdded.length - addedCursor
          : Math.min(run.items.length, selectedAdded.length - addedCursor);
      for (let i = 0; i < take; i++) {
        const add = selectedAdded[addedCursor++];
        if (add !== undefined) {
          out.push({
            kind: 'added',
            body: add.body,
            noNewline: add.noNewline,
          });
        }
      }
    }
    return { changed: true, entries: out };
  }

  const runs: {
    readonly kind: 'selected' | 'context';
    readonly items: HunkEntry[];
  }[] = [];
  for (const entry of added) {
    const kind = isAddedSelected(entry) ? 'selected' : 'context';
    const last = runs.at(-1);
    if (last?.kind === kind) {
      last.items.push(entry);
    } else {
      runs.push({ kind, items: [entry] });
    }
  }
  const selectedRuns = runs.filter((run) => run.kind === 'selected').length;
  if (selectedRuns === 0) {
    const atSlot = new Map<number, HunkEntry[]>();
    removed.forEach((entry, index) => {
      if (isRemovedSelected(entry)) {
        const slot = Math.min(index, added.length);
        const bucket = atSlot.get(slot) ?? [];
        bucket.push(entry);
        atSlot.set(slot, bucket);
      }
    });
    for (let i = 0; i <= added.length; i++) {
      for (const rem of atSlot.get(i) ?? []) {
        out.push({
          kind: 'removed',
          body: rem.body,
          noNewline: rem.noNewline,
        });
      }
      const add = added[i];
      if (add !== undefined) {
        out.push({
          kind: 'context',
          body: add.body,
          noNewline: add.noNewline,
        });
      }
    }
    return { changed: true, entries: out };
  }
  let removedCursor = 0;
  let seenSelected = 0;
  for (const run of runs) {
    if (run.kind === 'context') {
      for (const entry of run.items) {
        out.push({
          kind: 'context',
          body: entry.body,
          noNewline: entry.noNewline,
        });
      }
      continue;
    }
    seenSelected++;
    const take =
      seenSelected === selectedRuns
        ? selectedRemoved.length - removedCursor
        : Math.min(run.items.length, selectedRemoved.length - removedCursor);
    for (let i = 0; i < take; i++) {
      const rem = selectedRemoved[removedCursor++];
      if (rem !== undefined) {
        out.push({
          kind: 'removed',
          body: rem.body,
          noNewline: rem.noNewline,
        });
      }
    }
    for (const entry of run.items) {
      out.push({
        kind: 'added',
        body: entry.body,
        noNewline: entry.noNewline,
      });
    }
  }
  return { changed: true, entries: out };
}

function sliceHunk(
  hunk: ParsedHunk,
  selection: LineSelection,
  reverse: boolean,
  crlf: boolean,
): EmittedEntry[] | undefined {
  const raw: EmittedEntry[] = [];
  let changed = false;
  let i = 0;
  while (i < hunk.entries.length) {
    const entry = hunk.entries[i];
    if (entry.kind === 'context') {
      raw.push({
        kind: 'context',
        body: entry.body,
        noNewline: entry.noNewline,
      });
      i++;
      continue;
    }
    const removed: HunkEntry[] = [];
    const added: HunkEntry[] = [];
    while (i < hunk.entries.length && hunk.entries[i].kind !== 'context') {
      const current = hunk.entries[i++];
      if (current.kind === 'removed') {
        removed.push(current);
      } else {
        added.push(current);
      }
    }
    const block = emitChangeBlock(removed, added, selection, reverse);
    changed ||= block.changed;
    raw.push(...block.entries);
  }
  return changed ? normalizeNoNewlines(raw, crlf) : undefined;
}

interface SideTarget {
  readonly quoted: boolean;
  readonly bytes: Buffer;
}

function sidePath(rawTarget: Buffer, side: 'a' | 'b'): SideTarget | undefined {
  const stripped =
    rawTarget.length > 0 && rawTarget[rawTarget.length - 1] === tab
      ? rawTarget.subarray(0, rawTarget.length - 1)
      : rawTarget;
  const text = lineText(stripped);
  if (text.startsWith(`"${side}/`) && text.endsWith('"')) {
    return { quoted: true, bytes: stripped.subarray(3, stripped.length - 1) };
  }
  if (text.startsWith(`${side}/`)) {
    return { quoted: false, bytes: stripped.subarray(2) };
  }
  return undefined;
}

function formattedSide(side: 'a' | 'b', target: SideTarget): Buffer {
  return target.quoted
    ? Buffer.concat([Buffer.from(`"${side}/`), target.bytes, Buffer.from('"')])
    : Buffer.concat([Buffer.from(`${side}/`), target.bytes]);
}

function buildHeader(
  header: readonly Buffer[],
  options: {
    readonly keepNewFile: boolean;
    readonly keepDeletedFile: boolean;
    readonly flattenRename: boolean;
  },
): Buffer[] {
  let oldTarget: Buffer | undefined;
  let newTarget: Buffer | undefined;
  for (const line of header) {
    const text = lineText(line);
    if (text.startsWith('--- ')) {
      oldTarget = line.subarray(4);
    } else if (text.startsWith('+++ ')) {
      newTarget = line.subarray(4);
    }
  }
  const newPath =
    newTarget === undefined ? undefined : sidePath(newTarget, 'b');
  const oldPath =
    oldTarget === undefined ? undefined : sidePath(oldTarget, 'a');

  const out: Buffer[] = [];
  for (const line of header) {
    const text = lineText(line);
    if (
      text.startsWith('index ') ||
      text.startsWith('old mode ') ||
      text.startsWith('new mode ')
    ) {
      continue;
    }
    if (text.startsWith('new file mode ') && !options.keepNewFile) {
      continue;
    }
    if (text.startsWith('deleted file mode ') && !options.keepDeletedFile) {
      continue;
    }
    if (
      options.flattenRename &&
      (text.startsWith('similarity index ') ||
        text.startsWith('rename from ') ||
        text.startsWith('rename to ') ||
        text.startsWith('copy from ') ||
        text.startsWith('copy to '))
    ) {
      continue;
    }
    if (
      options.flattenRename &&
      newPath !== undefined &&
      text.startsWith('diff --git ')
    ) {
      out.push(
        Buffer.concat([
          Buffer.from('diff --git '),
          formattedSide('a', newPath),
          Buffer.from(' '),
          formattedSide('b', newPath),
        ]),
      );
      continue;
    }
    if (text === '--- /dev/null' && !options.keepNewFile && newPath) {
      out.push(
        Buffer.concat([Buffer.from('--- '), formattedSide('a', newPath)]),
      );
      continue;
    }
    if (
      options.flattenRename &&
      newPath !== undefined &&
      text.startsWith('--- ')
    ) {
      out.push(
        Buffer.concat([Buffer.from('--- '), formattedSide('a', newPath)]),
      );
      continue;
    }
    if (text === '+++ /dev/null' && !options.keepDeletedFile && oldPath) {
      out.push(
        Buffer.concat([Buffer.from('+++ '), formattedSide('b', oldPath)]),
      );
      continue;
    }
    out.push(line);
  }
  return out;
}

export function slicePatch(
  rawPatch: Buffer,
  selection: LineSelection,
  reverse: boolean,
): Buffer | undefined {
  if (selection.removed.size === 0 && selection.added.size === 0) {
    return undefined;
  }
  const { header, hunks, binary, multiSection } = parseRawPatch(rawPatch);
  if (
    multiSection ||
    binary ||
    hunks.length === 0 ||
    header.some((line) => nonRegularModeHeader.test(lineText(line)))
  ) {
    return undefined;
  }
  const availableRemoved = new Set<number>();
  const availableAdded = new Set<number>();
  for (const hunk of hunks) {
    for (const entry of hunk.entries) {
      if (entry.kind === 'removed' && entry.oldLine !== undefined) {
        availableRemoved.add(entry.oldLine);
      } else if (entry.kind === 'added' && entry.newLine !== undefined) {
        availableAdded.add(entry.newLine);
      }
    }
  }
  for (const line of selection.removed) {
    if (!availableRemoved.has(line)) {
      return undefined;
    }
  }
  for (const line of selection.added) {
    if (!availableAdded.has(line)) {
      return undefined;
    }
  }
  const isNewFile = header.some((line) =>
    lineText(line).startsWith('new file mode '),
  );
  const isDeletedFile = header.some((line) =>
    lineText(line).startsWith('deleted file mode '),
  );
  const isRenamed = header.some(
    (line) =>
      lineText(line).startsWith('rename from ') ||
      lineText(line).startsWith('copy from '),
  );

  const patchCrlf = usesCrlf(hunks.flatMap((hunk) => hunk.entries)) ?? false;
  const slicedHunks: {
    readonly hunk: ParsedHunk;
    readonly entries: readonly EmittedEntry[];
  }[] = [];
  for (const hunk of hunks) {
    const crlf = usesCrlf(hunk.entries) ?? patchCrlf;
    const entries = sliceHunk(hunk, selection, reverse, crlf);
    if (entries !== undefined) {
      slicedHunks.push({ hunk, entries });
    }
  }
  if (slicedHunks.length === 0) {
    return undefined;
  }

  const allOriginalRemovedSelected =
    hunks.every((hunk) =>
      hunk.entries.every(
        (entry) =>
          entry.kind !== 'removed' ||
          (entry.oldLine !== undefined && selection.removed.has(entry.oldLine)),
      ),
    ) &&
    slicedHunks.every(({ entries }) =>
      entries.every((entry) => entry.kind !== 'context'),
    );
  const allOriginalAddedSelected =
    hunks.every((hunk) =>
      hunk.entries.every(
        (entry) =>
          entry.kind !== 'added' ||
          (entry.newLine !== undefined && selection.added.has(entry.newLine)),
      ),
    ) &&
    slicedHunks.every(({ entries }) =>
      entries.every((entry) => entry.kind !== 'context'),
    );

  const keepNewFile = isNewFile && (!reverse || allOriginalAddedSelected);
  const keepDeletedFile =
    isDeletedFile && (reverse || allOriginalRemovedSelected);
  const flattenRename = isRenamed && reverse;

  const outLines: Buffer[] = buildHeader(header, {
    keepNewFile,
    keepDeletedFile,
    flattenRename,
  });

  let delta = 0;
  for (const { hunk, entries } of slicedHunks) {
    let oldCount = 0;
    let newCount = 0;
    for (const entry of entries) {
      if (entry.kind === 'context') {
        oldCount++;
        newCount++;
      } else if (entry.kind === 'removed') {
        oldCount++;
      } else {
        newCount++;
      }
    }
    let oldStart: number;
    let newStart: number;
    if (oldCount === 0) {
      oldStart = 0;
      newStart = reverse ? hunk.newStart : 1;
    } else if (newCount === 0) {
      oldStart = reverse ? 1 : hunk.oldStart;
      newStart = 0;
    } else if (reverse) {
      newStart = hunk.newStart;
      oldStart = Math.max(1, hunk.newStart - delta);
    } else {
      oldStart = hunk.oldStart;
      newStart = Math.max(1, hunk.oldStart + delta);
    }
    delta += newCount - oldCount;
    outLines.push(
      Buffer.from(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`),
    );
    for (const entry of entries) {
      outLines.push(prefixedLine(markerOf(entry.kind), entry.body));
      if (entry.noNewline) {
        outLines.push(noNewlineMarker);
      }
    }
  }

  return Buffer.concat(outLines.flatMap((line) => [line, lfBuf]));
}
