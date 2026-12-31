import type { RecoveryCopies } from '../lib/main/recoveryCopies';
import type { UserSettings } from '../shell/main/userSettings';
import { systemCodePage } from '../components/encodings/main/codePages';
import { readingFile, readWithinLimit } from '../lib/main/fileBlocks';
import { fs } from '../lib/main/files';
import { fileStampOf } from '../lib/main/fileVersions';
import { readTitle } from '../tools/canvas/main/pageTitles';
import { webReach } from './webRequests';
import { CanvasTool, maxBoardBytes } from '../tools/canvas/main/tool';
import {
  heldRetries,
  ReadOnlyFile,
  saveFile,
  type ReplaceFile,
} from '../lib/main/fileSaving';
import { watchFolder } from '../lib/main/watch';
import { userSaveFolder } from './userSaveFolder';

export function canvasToolOf(
  recovery: RecoveryCopies,
  userSettings: UserSettings,
): CanvasTool {
  let replaceFile: Promise<ReplaceFile> | undefined;
  const replaceOnWindows = (): Promise<ReplaceFile> => {
    replaceFile ??= import('./windowsReplaceFile')
      .then(({ windowsReplaceFile }) => windowsReplaceFile())
      .catch((error: unknown) => {
        replaceFile = undefined;
        throw error;
      });
    return replaceFile;
  };
  return new CanvasTool({
    recovery,
    showsGrid: () => userSettings.settings.tools.canvas.showGrid,
    saveShowGrid: (shown) => userSettings.setIn('canvas', 'showGrid', shown),
    sizeOf: async (file) => (await fs.promises.stat(file)).size,
    readFile: (file) => fs.promises.readFile(file),
    readWithin: (file, limit) => readWithinLimit(file, limit),
    stampOf: (file) => fileStampOf(file, maxBoardBytes),
    saveFile: async (file, bytes) =>
      saveFile(
        file,
        bytes,
        process.platform === 'win32'
          ? { replaceFile: await replaceOnWindows(), heldRetries }
          : {},
      ),
    readOnly: (error) => error instanceof ReadOnlyFile,
    watch: (file, onChange) => watchFolder(file, onChange),
    files: {
      realPath: (file) => fs.promises.realpath(file),
      isFolder: async (file) =>
        (await fs.promises.stat(file).catch(() => undefined))?.isDirectory() ??
        false,
      readHead: (file, bytes) => readingFile(file, (read) => read(0, bytes)),
      codePage: () => systemCodePage(process.platform),
    },
    titleOf: (url) => readTitle(url, webReach),
    saveFolder: () => userSaveFolder(userSettings),
  });
}
