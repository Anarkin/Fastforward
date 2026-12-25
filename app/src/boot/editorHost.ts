import type { RecoveryCopies } from '../lib/main/recoveryCopies';
import { fs } from '../lib/main/files';
import * as path from 'node:path';
import type { UserSettings } from '../shell/main/userSettings';
import type { GitLocator } from '../tools/git/main/gitLocator';
import { watchFolder } from '../lib/main/watch';
import { systemCodePage } from '../components/encodings/main/codePages';
import type { CommanderTool } from '../tools/commander/main/tool';
import { editorConfigOf } from '../lib/main/editorConfig';
import {
  heldRetries,
  saveFile,
  type ReplaceFile,
} from '../lib/main/fileSaving';
import { gitEndingOf } from '../tools/editor/main/gitEnding';
import {
  endingSourcesOf,
  textDefaultsOf,
  type TextDefaultSources,
} from '../tools/editor/main/textDefaults';
import { EditorTool, type EditorAccess } from '../tools/editor/main/tool';
import { userSaveFolder } from './userSaveFolder';

export interface EditorHostDeps {
  readonly userSettings: UserSettings;
  readonly git: Pick<GitLocator, 'path' | 'pending' | 'settled'>;
  readonly defaultSettingsCopy: string;
  readonly commanderTool: Pick<
    CommanderTool,
    'viewedCopy' | 'readOnlyCopy' | 'copySaved' | 'viewClosed'
  >;
  readonly viewEdited: EditorAccess['viewEdited'];
  readonly compareHistory: EditorAccess['compareHistory'];
  readonly openHttp?: EditorAccess['openHttp'];
  readonly recovery: RecoveryCopies;
}

export function editorToolOf({
  userSettings,
  git,
  defaultSettingsCopy,
  commanderTool,
  viewEdited,
  compareHistory,
  openHttp,
  recovery,
}: EditorHostDeps): EditorTool {
  const sources = (): TextDefaultSources => ({
    settings: userSettings.settings.tools.editor,
    editorConfig: (edited) =>
      editorConfigOf(edited, (config) =>
        fs.promises.readFile(config, 'utf8').catch(() => undefined),
      ),
    gitEnding: async (edited) => {
      if (git.pending) {
        await git.settled();
      }
      return git.path === undefined ? undefined : gitEndingOf(git.path, edited);
    },
  });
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
  return new EditorTool({
    watch: (file, onChange) => watchFolder(file, onChange),
    codePage: () => systemCodePage(process.platform),
    saveEdited: async (file, bytes, overwriteReadOnly) =>
      saveFile(file, bytes, {
        overwriteReadOnly,
        ...(process.platform === 'win32' && {
          replaceFile: await replaceOnWindows(),
          heldRetries,
        }),
      }),
    readOnlyFile: (file) => path.relative(file, defaultSettingsCopy) === '',
    editorDefaults: (file, asksGit) => textDefaultsOf(file, asksGit, sources()),
    editorSources: (file) => endingSourcesOf(file, sources()),
    closesBrackets: () => userSettings.settings.tools.editor.closeBrackets,
    viewedCopy: (file) => commanderTool.viewedCopy(file),
    readOnlyCopy: (file) => commanderTool.readOnlyCopy(file),
    copySaved: (file) => commanderTool.copySaved(file),
    closed: (file) => commanderTool.viewClosed(file),
    viewEdited,
    compareHistory,
    ...(openHttp !== undefined && { openHttp }),
    recovery,
    saveFolder: () => userSaveFolder(userSettings),
  });
}
