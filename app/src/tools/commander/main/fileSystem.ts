import {
  nodeFileSystem,
  type FileSystem,
  type LocalFileSystem,
} from './nodeFileSystem';

export type { FileSystem, LocalFileSystem };

let windowsFiles: Promise<LocalFileSystem> | undefined;

export function fileSystemFor(
  platform: NodeJS.Platform,
): Promise<LocalFileSystem> {
  if (platform !== 'win32') {
    return Promise.resolve(nodeFileSystem);
  }
  windowsFiles ??= import('./windowsFileSystem')
    .then(({ windowsFileSystem }) => windowsFileSystem())
    .catch((error: unknown) => {
      windowsFiles = undefined;
      throw error;
    });
  return windowsFiles;
}
