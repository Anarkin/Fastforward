import type { Entry } from '../shared/protocol';
import { nodeFileSystem } from './nodeFileSystem';

export interface FileSystem {
  list(folder: string): Promise<readonly Entry[]>;
  drives(): Promise<readonly string[]>;
}

export interface LocalFileSystem extends FileSystem {
  hidden(file: string): Promise<boolean>;
}

let windowsFiles: Promise<LocalFileSystem> | undefined;

export function fileSystemFor(
  platform: NodeJS.Platform,
): Promise<LocalFileSystem> {
  if (platform !== 'win32') {
    return Promise.resolve(nodeFileSystem);
  }
  windowsFiles ??= import('./windowsFileSystem.js')
    .then(({ windowsFileSystem }) => windowsFileSystem())
    .catch((error: unknown) => {
      windowsFiles = undefined;
      throw error;
    });
  return windowsFiles;
}
