import type { RecoveryCopies } from '../lib/main/recoveryCopies';
import { systemCodePage } from '../components/encodings/main/codePages';
import { readingFile } from '../lib/main/fileBlocks';
import { fs } from '../lib/main/files';
import { readTitle } from '../tools/canvas/main/pageTitles';
import { webReach } from './webRequests';
import { CanvasTool } from '../tools/canvas/main/tool';
import {
  ReadOnlyFile,
  saveFile,
  type ReplaceFile,
} from '../lib/main/fileSaving';
import { watchFolder } from '../lib/main/watch';

export function canvasToolOf(recovery: RecoveryCopies): CanvasTool {
  let replaceFile: Promise<ReplaceFile> | undefined;
  const replaceOnWindows = (): Promise<ReplaceFile> => {
    replaceFile ??= import('./windowsReplaceFile.js')
      .then(({ windowsReplaceFile }) => windowsReplaceFile())
      .catch((error: unknown) => {
        replaceFile = undefined;
        throw error;
      });
    return replaceFile;
  };
  return new CanvasTool({
    recovery,
    sizeOf: async (file) => (await fs.promises.stat(file)).size,
    readFile: (file) => fs.promises.readFile(file),
    saveFile: async (file, bytes) =>
      saveFile(
        file,
        bytes,
        process.platform === 'win32'
          ? { replaceFile: await replaceOnWindows() }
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
  });
}
