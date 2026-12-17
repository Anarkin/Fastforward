import { fs } from '../../../lib/main/files';
import * as path from 'node:path';
import { strings } from '../../../lib/shared/strings';
import type {
  AddListedOptions,
  ArchiveReader,
  ArchiveRefusal,
  ExtractOptions,
  Packing,
  ListedOptions,
  TestOptions,
} from './archiveReader';
import {
  hasLineBreak,
  listOf,
  packNames,
  passwordGiven,
  sevenZipAt,
  type SevenZip,
} from './sevenZip';
import {
  keptPattern,
  outcomeOf,
  packOutput,
  progressed,
  refusalOf,
  warningOf,
} from './sevenZipOutput';
import { listed } from './sevenZipListing';
import { packed } from './sevenZipPacking';

async function extracted(
  sevenZip: SevenZip,
  file: string,
  paths: readonly string[],
  into: string,
  { signal, onProgress, withoutFolders = false, password }: ExtractOptions = {},
): Promise<ArchiveRefusal | undefined> {
  if (password !== undefined && hasLineBreak(password)) {
    return { reason: strings.commander.passwordLineBreak };
  }
  const names = listOf(paths);
  if (names === undefined) {
    return { reason: strings.commander.lineBreakInName };
  }
  await fs.promises.mkdir(into, { recursive: true });
  const list = `${into}.paths`;
  await fs.promises.writeFile(list, names);
  const { switches, input } = passwordGiven(password);
  try {
    const run = await sevenZip(
      [
        withoutFolders ? 'e' : 'x',
        '-y',
        '-aou',
        ...switches,
        '-snz',
        '-spd',
        '-sccUTF-8',
        '-scsUTF-8',
        '-ssc',
        ...(onProgress === undefined ? [] : ['-bso0', '-bsp1']),
        `-o${into}`,
        `-i@${list}`,
        '--',
        file,
      ],
      {
        signal,
        input,
        ...(onProgress !== undefined && { onOutput: progressed(onProgress) }),
      },
    );
    return run.code === 0 || run.code === 1 ? undefined : refusalOf(run, file);
  } finally {
    await fs.promises.rm(list, { force: true });
  }
}

async function removed(
  sevenZip: SevenZip,
  file: string,
  paths: readonly string[],
  { listIn, password, signal, ...told }: ListedOptions,
): Promise<Packing> {
  if (password !== undefined && hasLineBreak(password)) {
    return { kind: 'refused', reason: strings.commander.passwordLineBreak };
  }
  const names = listOf(paths);
  if (names === undefined) {
    return { kind: 'refused', reason: strings.commander.lineBreakInName };
  }
  const list = path.join(listIn, 'removed.paths');
  await fs.promises.writeFile(list, names);
  const onOutput = packOutput(told, keptPattern);
  const { switches, input } = passwordGiven(password);
  try {
    const run = await sevenZip(
      [
        'd',
        '-y',
        ...switches,
        '-spd',
        '-sccUTF-8',
        '-scsUTF-8',
        '-ssc',
        ...(onOutput === undefined ? [] : ['-bsp1']),
        `-i@${list}`,
        '--',
        file,
      ],
      {
        ...(signal !== undefined && { signal }),
        ...(input !== undefined && { input }),
        ...(onOutput !== undefined && { onOutput }),
      },
    );
    if (run.code === 0) {
      return { kind: 'packed' };
    }
    return run.code === 1
      ? { kind: 'packed', warning: warningOf(run, file) }
      : { kind: 'refused', ...refusalOf(run, file) };
  } finally {
    await fs.promises.rm(list, { force: true });
  }
}

async function renamedIn(
  sevenZip: SevenZip,
  file: string,
  from: string,
  to: string,
  { listIn, password, signal, ...told }: ListedOptions,
): Promise<Packing> {
  if (password !== undefined && hasLineBreak(password)) {
    return { kind: 'refused', reason: strings.commander.passwordLineBreak };
  }
  const names = listOf([from, to]);
  if (names === undefined) {
    return { kind: 'refused', reason: strings.commander.lineBreakInName };
  }
  const list = path.join(listIn, 'renamed.paths');
  await fs.promises.writeFile(list, names);
  const onOutput = packOutput(told, keptPattern);
  const { switches, input } = passwordGiven(password);
  try {
    const run = await sevenZip(
      [
        'rn',
        '-y',
        ...switches,
        '-spd',
        '-sccUTF-8',
        '-scsUTF-8',
        '-ssc',
        ...(onOutput === undefined ? [] : ['-bsp1']),
        path.resolve(file),
        `@${list}`,
      ],
      {
        ...(signal !== undefined && { signal }),
        ...(input !== undefined && { input }),
        ...(onOutput !== undefined && { onOutput }),
      },
    );
    return outcomeOf(run, file);
  } finally {
    await fs.promises.rm(list, { force: true });
  }
}

async function addedTo(
  sevenZip: SevenZip,
  file: string,
  folder: string,
  items: readonly string[],
  { listIn, password, zipCipher, signal, ...told }: AddListedOptions,
): Promise<Packing> {
  if (password !== undefined && hasLineBreak(password)) {
    return { kind: 'refused', reason: strings.commander.passwordLineBreak };
  }
  const names = listOf(items);
  if (names === undefined) {
    return { kind: 'refused', reason: strings.commander.lineBreakInName };
  }
  const list = path.join(listIn, 'added.paths');
  await fs.promises.writeFile(list, names);
  const onOutput = packOutput(told);
  try {
    const run = await sevenZip(
      [
        'a',
        '-y',
        ...(password === undefined
          ? []
          : zipCipher === 'aes256'
            ? ['-p', '-mem=AES256']
            : ['-p']),
        ...packNames,
        ...(onOutput === undefined ? [] : ['-bsp1']),
        `-i@${list}`,
        '--',
        file,
      ],
      {
        cwd: folder,
        ...(signal !== undefined && { signal }),
        ...(password !== undefined && {
          input: `${password}\n${password}\n`,
        }),
        ...(onOutput !== undefined && { onOutput }),
      },
    );
    return outcomeOf(run, file);
  } finally {
    await fs.promises.rm(list, { force: true });
  }
}

async function tested(
  sevenZip: SevenZip,
  file: string,
  { password, signal, onProgress, only }: TestOptions,
): Promise<Packing> {
  if (password !== undefined && hasLineBreak(password)) {
    return { kind: 'refused', reason: strings.commander.passwordLineBreak };
  }
  const names = only && listOf([only.path]);
  if (only !== undefined && names === undefined) {
    return { kind: 'refused', reason: strings.commander.lineBreakInName };
  }
  const list = only && path.join(only.listIn, 'tested.paths');
  if (list !== undefined && names !== undefined) {
    await fs.promises.writeFile(list, names);
  }
  const { switches, input } = passwordGiven(password);
  const run = await sevenZip(
    [
      't',
      '-y',
      '-spd',
      ...switches,
      '-sccUTF-8',
      ...(list === undefined ? [] : ['-scsUTF-8', '-ssc', `-i@${list}`]),
      ...(onProgress === undefined ? [] : ['-bsp1']),
      '--',
      file,
    ],
    {
      ...(signal !== undefined && { signal }),
      ...(input !== undefined && { input }),
      ...(onProgress !== undefined && { onOutput: progressed(onProgress) }),
    },
  );
  return run.code === 0
    ? { kind: 'packed' }
    : { kind: 'refused', ...refusalOf(run, file) };
}

export function sevenZipReaderAt(program: string): ArchiveReader | undefined {
  return fs.existsSync(program)
    ? sevenZipReader(sevenZipAt(program))
    : undefined;
}

export function sevenZipReader(sevenZip: SevenZip): ArchiveReader {
  return {
    list: (file, signal, password) => listed(sevenZip, file, signal, password),
    extract: (file, paths, into, options) =>
      extracted(sevenZip, file, paths, into, options),
    pack: (plan, into, options) => packed(sevenZip, plan, into, options),
    remove: (file, paths, options) => removed(sevenZip, file, paths, options),
    rename: (file, from, to, options) =>
      renamedIn(sevenZip, file, from, to, options),
    add: (file, folder, items, options) =>
      addedTo(sevenZip, file, folder, items, options),
    test: (file, options) => tested(sevenZip, file, options),
  };
}
