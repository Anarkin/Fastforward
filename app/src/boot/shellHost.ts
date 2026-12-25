import { fs } from '../lib/main/files';
import { appFs } from '../lib/main/appFiles';
import * as path from 'node:path';
import { app, clipboard, dialog, shell } from 'electron';
import { brand } from '../lib/shared/brand';
import { hasCode } from '../lib/shared/errors';
import { strings } from '../lib/shared/strings';
import type { ShellHost } from '../shell/main/shell';
import type { UserSettings } from '../shell/main/userSettings';
import type { Sentence } from '../lib/shared/sentences';
import type { GitLocator } from '../tools/git/main/gitLocator';
import { writeReadOnly } from './readOnlyFile';
import type { AppWindows } from './appWindows';
import type { QuitGuard } from './quitGuard';
import { installOrAsk, type Updates } from './updates';
import type { Elevation } from '../shell/shared/protocol';
import { tearsOffTabs } from './tabDrag';
import {
  fileSystemFor,
  type LocalFileSystem,
} from '../tools/commander/main/fileSystem';
import { partLooksOf } from '../tools/commander/main/partLooks';
import { pathFactsOf } from '../tools/commander/main/pathFacts';
import { inRepository } from '../tools/commander/main/repositories';
import type { GitTool } from '../tools/git/main/tool';
import { shellMenuIn } from './shellMenu';
import {
  commandFiles,
  commandState,
  installCommand,
  linkAsAdmin,
  type CommandPlace,
} from './terminalCommand';
import { clipboardText } from '../lib/shared/clipboardText';

export interface ShellHostDeps {
  readonly dist: string;
  readonly development: boolean;
  readonly userSettingsFile: string;
  readonly defaultSettingsCopy: string;
  readonly userSettings: UserSettings;
  readonly untoldStateProblems: Sentence[];
  readonly updates: Updates;
  readonly quitGuard: QuitGuard;
  readonly git: GitLocator;
  readonly system: string;
  readonly elevated: () => Elevation | undefined;
  readonly commandPlace: CommandPlace | undefined;
  readonly windows: AppWindows;
  readonly gitTool: Pick<GitTool, 'cloneInto' | 'initRepositoryIn'>;
  readonly editRefusal: (file: string) => Promise<Sentence | undefined>;
}

export function shellHostOf({
  dist,
  development,
  userSettingsFile,
  defaultSettingsCopy,
  userSettings,
  untoldStateProblems,
  updates,
  quitGuard,
  git,
  system,
  elevated,
  commandPlace,
  windows,
  gitTool,
  editRefusal,
}: ShellHostDeps): ShellHost {
  let looking: Promise<LocalFileSystem> | undefined;
  return {
    userSettingsFile: async () => {
      await userSettings.afterSaved(async () => {
        await fs.promises.mkdir(path.dirname(userSettingsFile), {
          recursive: true,
        });
        try {
          await fs.promises.writeFile(userSettingsFile, '{}\n', { flag: 'wx' });
        } catch (error) {
          if (!hasCode(error, 'EEXIST')) {
            throw error;
          }
        }
      });
      return userSettingsFile;
    },
    defaultSettingsFile: () => {
      writeReadOnly(
        defaultSettingsCopy,
        appFs.readFileSync(path.join(dist, 'settings.json'), 'utf8'),
      );
      return Promise.resolve(defaultSettingsCopy);
    },
    settingsProblems: () => userSettings.problems,
    stateProblems: () => untoldStateProblems.splice(0),
    checkForUpdates: () => updates.check(true),
    installUpdate: () =>
      installOrAsk(
        updates.status,
        (then) => quitGuard.holds(then),
        () => updates.install(),
      ),
    quit: () => quitGuard.confirmed(),
    cancelQuit: () => quitGuard.cancelled(),
    quitApp: () => app.quit(),
    quitWithoutGpu: () => {
      dialog.showErrorBox(brand.name, strings.common.noGpu);
      app.exit(1);
    },
    updateStatus: () => updates.status,
    about: () => {
      const currentElevation = elevated();
      return {
        version: app.getVersion(),
        development,
        ...(git.git.kind === 'found' && { git: git.git.version }),
        system,
        ...(currentElevation !== undefined && { elevated: currentElevation }),
      };
    },
    copyText: (text) => {
      void clipboard.writeText(clipboardText(text, process.platform));
    },
    badgeTaskbar: (id, badge) => windows.badge(id, badge),
    openWithSystem: (file) => shell.openPath(file),
    canInstallCommand: () => commandPlace !== undefined,
    commandState: () =>
      commandPlace === undefined
        ? Promise.resolve('taken')
        : commandState(commandPlace, commandFiles),
    installCommand: () =>
      commandPlace === undefined
        ? Promise.resolve({ kind: 'cancelled' })
        : installCommand(
            commandPlace,
            commandFiles,
            linkAsAdmin(),
            (process.env.PATH ?? '').split(path.delimiter),
          ),
    openWindow: (id, near) => windows.openNear(id, near),
    closeWindow: (id) => windows.close(id),
    showWindow: (id) => windows.show(id),
    tearsOff: () =>
      tearsOffTabs(
        process.platform,
        process.env,
        app.commandLine.getSwitchValue('ozone-platform'),
      ),
    drag: (window, event) => windows.dragged(window, event),
    pathFacts: async (file) => {
      if (git.pending) {
        await git.settled();
      }
      return pathFactsOf(
        file,
        {
          stat: (at) => fs.promises.stat(at).catch(() => undefined),
          inRepository: (folder) => inRepository(folder),
          gitMissing: () => git.path === undefined,
        },
        process.platform,
      );
    },
    editRefusal: (file) => editRefusal(file),
    cloneInto: (folder) => gitTool.cloneInto(folder),
    initRepository: (folder) => gitTool.initRepositoryIn(folder),
    ...(process.platform === 'win32' && {
      shellMenu: shellMenuIn(windows, dist),
    }),
    partLooks: async (paths) => {
      looking ??= fileSystemFor(process.platform).catch((error: unknown) => {
        looking = undefined;
        throw error;
      });
      const files = await looking;
      return partLooksOf(
        paths,
        {
          hidden: (file) => files.hidden(file),
          stat: (file) => fs.promises.stat(file).catch(() => undefined),
        },
        process.platform,
      );
    },
  };
}
