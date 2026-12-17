import { createHash } from 'node:crypto';
import { join } from 'node:path';
import {
  diffArgs,
  diffOptionArgs,
  type PatchScope,
} from '../../../components/diff/main/args';
import { withOutsideGit } from '../../../components/diff/main/outside';
import { systemCodePage } from '../../../components/encodings/main/codePages';
import { placeWholeCopy } from '../../../components/encodings/main/wholeCopy';
import { decodedPatch, mayNeedDecoding } from './decodedPatch';
import { cleanWorkingFile, maxFileSize } from './files';
import { blobOf, readObjects } from './objects';
import { runGit } from './run';

export async function decodedHunks(
  gitPath: string,
  copies: string,
  old: string,
  changed: string,
  scope: Pick<PatchScope, 'entireFile' | 'ignoreWhitespace'>,
): Promise<string> {
  const folder = join(
    copies,
    createHash('sha256').update(old).update('\0').update(changed).digest('hex'),
  );
  const oldFile = join(folder, 'old');
  const newFile = join(folder, 'new');
  await Promise.all([
    placeWholeCopy(oldFile, old),
    placeWholeCopy(newFile, changed),
  ]);
  return withOutsideGit((outside) =>
    runGit(
      gitPath,
      outside.cwd,
      [
        '-c',
        'core.autocrlf=false',
        '-c',
        'core.attributesFile=',
        'diff',
        '--no-index',
        ...diffArgs,
        ...diffOptionArgs(scope),
        '--',
        oldFile,
        newFile,
      ],
      {
        okExitCodes: [0, 1],
        readsNoRepository: true,
        env: {
          GIT_CEILING_DIRECTORIES: outside.ceiling,
          GIT_ATTR_NOSYSTEM: '1',
        },
      },
    ),
  );
}

export async function decodeRepositoryPatch(
  gitPath: string,
  root: string,
  copies: string,
  patch: string,
  scope: Pick<PatchScope, 'entireFile' | 'ignoreWhitespace'>,
  options: {
    readonly onDisk: boolean;
    readonly diskSide: 'old' | 'new';
    readonly signal?: AbortSignal;
  },
): Promise<string> {
  if (!mayNeedDecoding(patch)) {
    return patch;
  }
  return decodedPatch(patch, {
    blobsOf: async (ids) => {
      const found = new Map<string, Buffer>();
      for (const read of await readObjects(
        gitPath,
        root,
        ids,
        maxFileSize,
        undefined,
        options.signal,
      )) {
        const blob = blobOf(read);
        if (blob?.kind === 'object') {
          found.set(blob.id, blob.content);
        }
      }
      return found;
    },
    fileOf: async (path) =>
      options.onDisk
        ? cleanWorkingFile(gitPath, root, path, maxFileSize)
        : undefined,
    hunksOf: (old, changed) =>
      decodedHunks(gitPath, copies, old, changed, scope),
    codePage: await systemCodePage(process.platform),
    diskSide: options.diskSide,
    ...(scope.ignoreWhitespace ? { omitEmpty: true } : {}),
  });
}
