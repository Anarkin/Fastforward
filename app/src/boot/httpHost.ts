import { clipboard } from 'electron';
import { systemCodePage } from '../components/encodings/main/codePages';
import { fs } from '../lib/main/files';
import type { PatternSearch } from '../lib/main/patternSearch';
import { clipboardText } from '../lib/shared/clipboardText';
import type { UserSettings } from '../shell/main/userSettings';
import { HttpTool } from '../tools/http/main/tool';
import { sendHttpRequest } from './httpRequests';

export function httpToolOf({
  userSettings,
  patterns,
  chooseFolders,
}: {
  readonly userSettings: UserSettings;
  readonly patterns: PatternSearch;
  readonly chooseFolders: (
    options: Electron.OpenDialogOptions,
  ) => Promise<Electron.OpenDialogReturnValue>;
}): HttpTool {
  return new HttpTool({
    send: sendHttpRequest,
    copy: (text) => {
      void clipboard.writeText(clipboardText(text, process.platform));
    },
    sizeOf: async (file) => (await fs.promises.stat(file)).size,
    readFile: async (file) =>
      (await fs.promises.readFile(file)).toString('utf8'),
    codePage: () => systemCodePage(process.platform),
    defaultOptions: () => {
      const cfg = userSettings.settings.tools.http;
      return {
        followRedirects: cfg.followRedirects,
        verifyTls: cfg.verifyTls,
        timeoutMs: Math.max(0, Math.round(cfg.timeoutSeconds * 1000)),
      };
    },
    closeBrackets: () => userSettings.settings.tools.editor.closeBrackets,
    patterns,
    chooseFile: async () => {
      const picked = await chooseFolders({ properties: ['openFile'] });
      return picked.canceled ? undefined : picked.filePaths[0];
    },
  });
}
