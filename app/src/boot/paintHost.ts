import { app } from 'electron';
import {
  heldRetries,
  saveFile,
  type ReplaceFile,
} from '../lib/main/fileSaving';
import { resolvedSaveFolder } from '../lib/main/saveFolder';
import { watchFolder } from '../lib/main/watch';
import type { UserSettings } from '../shell/main/userSettings';
import type { CommanderTool } from '../tools/commander/main/tool';
import { PaintTool } from '../tools/paint/main/tool';
import { readClipboardImage, writeClipboardImage } from './clipboardImage';

export function paintToolOf({
  userSettings,
  commanderTool,
}: {
  readonly userSettings: UserSettings;
  readonly commanderTool: Pick<CommanderTool, 'hiddenParts'>;
}): PaintTool {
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
  return new PaintTool({
    realSize: () => userSettings.settings.tools.paint.realSize,
    saveRealSize: (realSize) =>
      userSettings.setIn('paint', 'realSize', realSize),
    saveFolder: () =>
      resolvedSaveFolder(userSettings.settings.saveFolder, () =>
        app.getPath('downloads'),
      ),
    saveFile: async (file, bytes) =>
      saveFile(
        file,
        bytes,
        process.platform === 'win32'
          ? { replaceFile: await replaceOnWindows(), heldRetries }
          : {},
      ),
    watch: (file, onChange) => watchFolder(file, onChange),
    hiddenParts: (file) => commanderTool.hiddenParts(file),
    copyImage: (bytes, options) => writeClipboardImage(bytes, options),
    readClipboardImage: () => readClipboardImage(),
  });
}
