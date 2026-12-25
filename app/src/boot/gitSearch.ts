import { findGit, type GitSearch } from '../tools/git/main/locate';
import { GitLocator } from '../tools/git/main/gitLocator';
import { withFoldersSavedSince, type ReadSavedPath } from './savedPath';
import { withLoginShellEnv } from './shellPath';

export function startGitLocator(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  prepareEnv: (
    platform: NodeJS.Platform,
    env: NodeJS.ProcessEnv,
  ) => Promise<void> = withLoginShellEnv,
  readSaved: (
    platform: NodeJS.Platform,
  ) => Promise<ReadSavedPath> = savedPathReader,
  find: (env?: NodeJS.ProcessEnv) => Promise<GitSearch> = findGit,
): GitLocator {
  const safeReadSaved = (): Promise<ReadSavedPath> =>
    readSaved(platform).catch(() => () => []);
  let searchAgain: (() => Promise<GitSearch>) | undefined;
  const initial = prepareEnv(platform, env)
    .catch(() => undefined)
    .then(() => find(env).catch((): GitSearch => ({ kind: 'missing' })))
    .then(async (found) => {
      if (found.kind !== 'found') {
        searchAgain = searchingAgain(env, await safeReadSaved(), find);
      }
      return found;
    });
  return new GitLocator(initial, async () => {
    await initial;
    searchAgain ??= searchingAgain(env, await safeReadSaved(), find);
    return searchAgain();
  });
}

export function searchingAgain(
  env: NodeJS.ProcessEnv,
  readSaved: ReadSavedPath,
  find: (env: NodeJS.ProcessEnv) => Promise<GitSearch> = findGit,
): () => Promise<GitSearch> {
  const atStart = readSaved();
  return () => find(withFoldersSavedSince(env, atStart, readSaved()));
}

async function savedPathReader(
  platform: NodeJS.Platform,
): Promise<ReadSavedPath> {
  if (platform !== 'win32') {
    return () => [];
  }
  try {
    const { windowsSavedPath } = await import('./windowsSavedPath');
    const read = windowsSavedPath();
    return () => {
      try {
        return read();
      } catch {
        return [];
      }
    };
  } catch {
    return () => [];
  }
}
