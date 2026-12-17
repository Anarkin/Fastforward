import { randomUUID } from 'node:crypto';
import { hasCode } from '../../../lib/shared/errors';
import { heldRetries, isHeld } from '../../../lib/main/fileSaving';
import { fs } from '../../../lib/main/files';
import * as path from 'node:path';
import type {
  ArchiveReader,
  PackOptions,
  PackPlan,
  Packing,
} from './archiveReader';
import { strings } from '../../../lib/shared/strings';
import { encrypts } from '../shared/packing';
import { folderKey } from '../shared/paths';
import { renameUnlessTaken } from './renaming';

const partSuffix = /\.(\d{3,})$/;

interface PartFile {
  readonly file: string;
  readonly number: number;
  readonly suffix: string;
}

class TakenError extends Error {
  constructor() {
    super('Archive already exists');
  }
}

async function partsOf(
  file: string,
  platform: NodeJS.Platform,
): Promise<PartFile[]> {
  const folder = path.dirname(file);
  const nameKey = folderKey(path.basename(file), platform);
  const names = await fs.promises.readdir(folder).catch(() => []);
  return names
    .flatMap((each) => {
      const matched = partSuffix.exec(each);
      if (matched === null) {
        return [];
      }
      const stem = each.slice(0, matched.index);
      const number = matched[1];
      return number !== undefined && folderKey(stem, platform) === nameKey
        ? [
            {
              file: path.join(folder, each),
              number: Number(number),
              suffix: matched[0],
            },
          ]
        : [];
    })
    .toSorted((one, other) => one.number - other.number);
}

export async function hasArchiveTarget(
  archive: string,
  volumeBytes: number | undefined,
  platform: NodeJS.Platform,
): Promise<boolean> {
  if (volumeBytes === undefined) {
    return isThere(archive);
  }
  return (await partsOf(archive, platform)).length > 0;
}

async function removed(files: readonly string[]): Promise<void> {
  await Promise.all(
    files.map((file) =>
      fs.promises.rm(file, { force: true }).catch(() => undefined),
    ),
  );
}

async function withoutHold(run: () => Promise<void>): Promise<void> {
  for (const delay of heldRetries) {
    try {
      await run();
      return;
    } catch (error) {
      if (!isHeld(error)) {
        throw error;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
  await run();
}

function renameWithoutHold(from: string, to: string): Promise<void> {
  return withoutHold(() => fs.promises.rename(from, to));
}

function renameUnlessTakenWithoutHold(
  from: string,
  to: string,
  platform: NodeJS.Platform,
): Promise<void> {
  return withoutHold(() => renameUnlessTaken(from, to, platform));
}

async function renamedAll(
  moves: readonly (readonly [string, string])[],
  move: (from: string, to: string) => Promise<void> = renameWithoutHold,
): Promise<void> {
  const done: (readonly [string, string])[] = [];
  try {
    for (const [from, to] of moves) {
      await move(from, to);
      done.push([from, to]);
    }
  } catch (error) {
    for (const [from, to] of done.toReversed()) {
      await renameWithoutHold(to, from).catch(() => undefined);
    }
    throw error;
  }
}

async function placed(
  temporary: string,
  plan: PackPlan,
  platform: NodeJS.Platform,
): Promise<void> {
  if (plan.volumeBytes === undefined) {
    if (plan.replace === false) {
      try {
        await renameUnlessTakenWithoutHold(temporary, plan.archive, platform);
      } catch (error) {
        if (hasCode(error, 'EEXIST')) {
          throw new TakenError();
        }
        throw error;
      }
      return;
    }
    await renameWithoutHold(temporary, plan.archive);
    return;
  }
  const made = await partsOf(temporary, platform);
  const existing = await partsOf(plan.archive, platform);
  if (plan.replace === false) {
    if (existing.length > 0) {
      throw new TakenError();
    }
    try {
      await renamedAll(
        made.map(
          (part) => [part.file, `${plan.archive}${part.suffix}`] as const,
        ),
        (from, to) => renameUnlessTakenWithoutHold(from, to, platform),
      );
    } catch (error) {
      if (hasCode(error, 'EEXIST')) {
        throw new TakenError();
      }
      throw error;
    }
    return;
  }
  const there = new Map(existing.map((part) => [part.number, part]));
  const old: PartFile[] = [];
  for (let number = 1; ; number++) {
    const found = there.get(number);
    if (found === undefined) {
      break;
    }
    old.push(found);
  }
  const aside = old.map(
    (part) => [part.file, `${temporary}.was${part.suffix}`] as const,
  );
  await renamedAll(aside);
  try {
    await renamedAll(
      made.map((part) => [part.file, `${plan.archive}${part.suffix}`] as const),
    );
  } catch (error) {
    await renamedAll(aside.map(([part, was]) => [was, part] as const)).catch(
      () => undefined,
    );
    throw error;
  }
  await removed(aside.map(([, was]) => was));
  const left = new Map(
    (await partsOf(plan.archive, platform)).map((part) => [
      part.number,
      part.file,
    ]),
  );
  const beyond: string[] = [];
  for (let number = made.length + 1; ; number++) {
    const found = left.get(number);
    if (found === undefined) {
      break;
    }
    beyond.push(found);
  }
  await removed(beyond);
}

const temporaryEnding = /\.[0-9a-f]{8}\.packing(?:\.\d+|\.paths)?$/i;

const writing = new Set<string>();

async function leftBefore(
  archive: string,
  platform: NodeJS.Platform,
): Promise<void> {
  const folder = path.dirname(archive);
  const nameKey = folderKey(path.basename(archive), platform);
  const names = await fs.promises.readdir(folder).catch(() => []);
  await removed(
    names.flatMap((each) => {
      const matched = temporaryEnding.exec(each);
      if (matched === null) {
        return [];
      }
      const stem = each.slice(0, matched.index);
      const file = path.join(folder, each);
      const base = folderKey(file.replace(/\.(?:\d+|paths)$/i, ''), platform);
      return folderKey(stem, platform) === nameKey && !writing.has(base)
        ? [file]
        : [];
    }),
  );
}

const isThere = (file: string) =>
  fs.promises.lstat(file).then(
    () => true,
    () => false,
  );

export async function packInto(
  reader: ArchiveReader,
  plan: PackPlan,
  options: PackOptions = {},
  platform: NodeJS.Platform = process.platform,
): Promise<Packing> {
  if (
    plan.replace === false &&
    (await hasArchiveTarget(plan.archive, plan.volumeBytes, platform))
  ) {
    return {
      kind: 'refused',
      reason: strings.commander.archiveThereKept(plan.archive),
    };
  }
  await leftBefore(plan.archive, platform);
  const temporary = `${plan.archive}.${randomUUID().slice(0, 8)}.packing`;
  const writingKey = folderKey(temporary, platform);
  writing.add(writingKey);
  const leftovers = async () =>
    removed([
      temporary,
      ...(await partsOf(temporary, platform)).map((part) => part.file),
    ]);
  try {
    const packed = await reader.pack(plan, temporary, options);
    if (packed.kind === 'refused') {
      await leftovers();
      return packed;
    }
    if (
      packed.warning !== undefined &&
      (await hasArchiveTarget(plan.archive, plan.volumeBytes, platform))
    ) {
      await leftovers();
      return {
        kind: 'refused',
        reason: strings.commander.packWarnedKept(plan.archive, packed.warning),
      };
    }
    if (plan.test === true) {
      options.onTesting?.();
      const [first] =
        plan.volumeBytes === undefined
          ? []
          : await partsOf(temporary, platform);
      const { signal, onProgress } = options;
      const tested = await reader.test(first?.file ?? temporary, {
        ...(signal !== undefined && { signal }),
        ...(onProgress !== undefined && { onProgress }),
        ...(plan.password !== undefined &&
          encrypts(plan.format) && { password: plan.password }),
      });
      if (tested.kind === 'refused') {
        await leftovers();
        return {
          kind: 'refused',
          reason: strings.commander.archiveTestFailed(tested.reason),
        };
      }
    }
    await placed(temporary, plan, platform);
    return packed;
  } catch (error) {
    await leftovers();
    if (error instanceof TakenError) {
      return {
        kind: 'refused',
        reason: strings.commander.archiveThereKept(plan.archive),
      };
    }
    throw error;
  } finally {
    writing.delete(writingKey);
  }
}
