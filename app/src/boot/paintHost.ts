import { nativeTheme } from 'electron';
import {
  heldRetries,
  saveFile,
  type ReplaceFile,
} from '../lib/main/fileSaving';
import { watchFolder } from '../lib/main/watch';
import type { JsonFileStore } from '../shell/main/stateFile';
import { toolState } from '../shell/main/storage';
import type { UserSettings } from '../shell/main/userSettings';
import type { CommanderTool } from '../tools/commander/main/tool';
import { blankColorOf } from '../tools/paint/main/blankColor';
import { PaintTool } from '../tools/paint/main/tool';
import { blankImage } from './blankImage';
import { readClipboardImage, writeClipboardImage } from './clipboardImage';
import { userSaveFolder } from './userSaveFolder';

export function paintToolOf({
  userSettings,
  state,
  commanderTool,
}: {
  readonly userSettings: UserSettings;
  readonly state: JsonFileStore;
  readonly commanderTool: Pick<
    CommanderTool,
    'hiddenParts' | 'imageWithMetadataOf'
  >;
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
    store: toolState(state, 'paint'),
    saveFolder: () => userSaveFolder(userSettings),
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
    withMetadataOf: (original, rendered, extension) =>
      commanderTool.imageWithMetadataOf(original, rendered, extension),
    copyImage: (bytes, options) => writeClipboardImage(bytes, options),
    readClipboardImage: () => readClipboardImage(),
    blankImage: (size) =>
      blankImage(
        blankColorOf(
          userSettings.settings.colors,
          nativeTheme.shouldUseDarkColors,
        ),
        size,
      ),
  });
}
