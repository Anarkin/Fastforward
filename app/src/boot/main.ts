import { fs } from '../lib/main/files';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  app,
  BrowserWindow,
  dialog,
  Menu,
  nativeTheme,
  powerMonitor,
  protocol,
  shell,
  systemPreferences,
  webContents,
} from 'electron';
import {
  foldersHandedOff,
  pathsOf,
  handOff,
  startedAgainWith,
} from './commandLine';
import { prettyName, systemOf } from './system';
import { writesEnded } from '../tools/git/main/gitProcesses';
import { keepGitRunningWhile, stopRunningGit } from '../tools/git/main/run';
import { tellSlowGitTo } from '../tools/git/main/slowGit';
import { errorLine, fileLog, type Log } from '../lib/main/log';
import { setKeyPlatform } from '../lib/shared/keymap';
import { brand } from '../lib/shared/brand';
import { strings } from '../lib/shared/strings';
import { plainOf, type Sentence } from '../lib/shared/sentences';
import { readDefaults, type Theme } from '../shell/main/settings';
import { UserSettings } from '../shell/main/userSettings';
import { watchSettings } from '../shell/main/settingsWatch';
import { JsonFileStore } from '../shell/main/stateFile';
import { Storage } from '../shell/main/storage';
import { fileSystemFor } from '../tools/commander/main/fileSystem';
import { PdfPlaces } from '../tools/viewer/main/pdfPlaces';
import { runHelper } from '../tools/commander/main/helper';
import { helperOf } from '../tools/commander/main/helperProtocol';
import type { Shell } from '../shell/main/shell';
import { privilegedAppScheme } from './files';
import { showAgain } from './showAgain';
import { AppWindows } from './appWindows';
import { serveApp } from './appProtocol';
import { keepCommandPointed, keepExplorerMenu } from './installs';
import { archivesFolder, profileFolder, viewedFilesFolder } from './profile';
import { QuitGuard } from './quitGuard';
import { exitOnFailure, flushBeforeQuit } from './quit';
import { AppliedSettings } from './settingsApplied';
import {
  listenSecondInstance,
  type SecondInstanceQueue,
} from './secondInstance';
import { watchQuit } from './quitWatch';
import { whileWindowOpen } from './whileWindowOpen';
import { reloadOnRebuild } from './rebuild';
import { commandPlaceOf, type CommandPlace } from './terminalCommand';
import { createLazyAutoUpdater, Updates, type Updater } from './updates';
import { runsAsAppImage, updateMode } from './installation';
import { removeUnviewedCopies, viewedRootsOf } from './viewedFiles';
import { workFolders } from '../tools/commander/main/workFolders';
import { startGitLocator } from './gitSearch';
import { withLoginShellEnv } from './shellPath';
import { needsGit } from '../tools/git/main/gitLocator';
import type { GitSearch } from '../tools/git/main/locate';
import type { Elevation } from '../shell/shared/protocol';
import {
  recoveryCopies,
  type RecoveryCopies,
} from '../lib/main/recoveryCopies';
import { patternWorker, type PatternSearch } from '../lib/main/patternSearch';
import { powerEventsOf } from './awakeHost';
import { idleThresholdSeconds } from '../tools/awake/main/tool';
import { runsElevated } from './elevated';
import { turnOffUnusedFeatures } from './chromiumFeatures';
import { raiseThreadsOnQuit } from './quitThreads';
import { macThreads } from './macThreads';
import { endNetworkServiceAfterQuit } from './quitNetwork';
import { runAfterApp } from './afterApp';
import { buildAppTools, type AppViews } from './appWiring';

const dist = __dirname;
const development = !app.isPackaged;

turnOffUnusedFeatures(app.commandLine);

protocol.registerSchemesAsPrivileged([privilegedAppScheme]);

const helper = helperOf(process.argv);

if (helper === undefined) {
  startApp();
} else {
  const helperUserData = fs.mkdtempSync(
    path.join(app.getPath('temp'), `${brand.slug}-commander-helper-`),
  );
  app.setPath('userData', helperUserData);
  runHelper(
    helper,
    () => fileSystemFor(process.platform),
    () => {
      try {
        fs.rmSync(helperUserData, { recursive: true, force: true });
      } catch {}
      app.exit(0);
    },
  );
}

function startApp(): void {
  const userDataDir = profileFolder(
    development,
    app.commandLine.getSwitchValue('user-data-dir'),
    app.getPath('appData'),
  );
  if (userDataDir) {
    app.setPath('userData', userDataDir);
    app.setPath('logs', path.join(userDataDir, 'logs'));
  }

  const askedFolders = pathsOf(process.argv, process.defaultApp, process.cwd());

  if (app.requestSingleInstanceLock(handOff(askedFolders))) {
    const secondInstances = listenSecondInstance(app);
    void exitOnFailure(app, start(askedFolders, secondInstances), (error) =>
      dialog.showErrorBox(
        brand.name,
        strings.app.couldNotStart(errorLine(error)),
      ),
    );
  } else {
    app.quit();
  }
}

interface ProfileStorage {
  readonly userSettingsFile: string;
  readonly defaultSettingsCopy: string;
  readonly userSettings: UserSettings;
  readonly state: JsonFileStore;
  readonly untoldStateProblems: Sentence[];
  readonly pdfPlaces: PdfPlaces;
  readonly recovery: RecoveryCopies;
  readonly storage: Storage;
}

async function openProfile(profile: string): Promise<ProfileStorage> {
  const defaults = readDefaults(path.join(dist, 'settings.json'));
  const userSettingsFile = path.join(profile, 'settings.user.json');
  const defaultSettingsCopy = path.join(profile, 'settings.defaults.json');
  const userSettings = new UserSettings(defaults, userSettingsFile);
  const [state, recovery] = await Promise.all([
    JsonFileStore.open(path.join(profile, 'state.json')),
    recoveryCopies(path.join(profile, 'recovery')),
  ]);
  const untoldStateProblems = [...state.problems];
  const pdfPlaces = new PdfPlaces(path.join(profile, 'pdf-places.json'));
  const storage = new Storage(userSettings, state);
  return {
    userSettingsFile,
    defaultSettingsCopy,
    userSettings,
    state,
    untoldStateProblems,
    pdfPlaces,
    recovery,
    storage,
  };
}

interface QuitHandles {
  asking: Shell | undefined;
  patterns: PatternSearch | undefined;
  appliedSettings: AppliedSettings | undefined;
  activeTerminal: { quitEnded(): Promise<void> } | undefined;
  activeCommander:
    { quitEnded(): Promise<void>; changingFiles(): boolean } | undefined;
}

function attachAppLifecycle({
  log,
  windows,
  views,
  archiveWork,
  profileStorage,
  handles,
  secondInstances,
  execPath,
}: {
  readonly log: Log;
  readonly windows: AppWindows;
  readonly views: Promise<AppViews>;
  readonly archiveWork: ReturnType<typeof workFolders>;
  readonly profileStorage: ProfileStorage;
  readonly handles: QuitHandles;
  readonly secondInstances: SecondInstanceQueue;
  readonly execPath: () => string | undefined;
}): () => void {
  const { state, userSettings, pdfPlaces, recovery } = profileStorage;
  const quitting = flushBeforeQuit(
    app,
    {
      waited: { tools: () => handles.asking?.quitWaits() ?? Promise.resolve() },
      ending: () => {
        handles.appliedSettings?.stop();
        handles.asking?.quit();
        handles.patterns?.close();
      },
      saved: {
        state: () => state.saved(),
        settings: () => userSettings.saved(),
        pdfPlaces: () => pdfPlaces.saved(),
        recovery: () => recovery.flush(),
      },
      stopped: {
        git: () => stopRunningGit(Infinity),
        archives: () => archiveWork.clear(),
        terminal: () =>
          handles.activeTerminal?.quitEnded() ?? Promise.resolve(),
        transfers: () =>
          handles.activeCommander?.quitEnded() ?? Promise.resolve(),
      },
      execPath,
    },
    (line) => log.info(line),
    undefined,
    (error) => log.error(error),
  );
  secondInstances.attach((additionalData) => {
    const folders = foldersHandedOff(additionalData);
    if (
      quitting.startedAgainAfter(folders, (merged) =>
        startedAgainWith(process.argv, process.defaultApp, merged),
      )
    ) {
      return;
    }
    const window = windows.focusedWindow();
    if (window !== undefined) {
      showAgain(window);
    }
    if (process.platform === 'darwin') {
      app.focus({ steal: true });
    }
    if (folders.length > 0) {
      void views.then(({ shell: view }) => view.openPaths(folders));
    }
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => log.info(strings.log.quitting));
  if (process.platform === 'darwin') {
    raiseThreadsOnQuit(app, macThreads, (line) => log.info(line));
    endNetworkServiceAfterQuit(
      app,
      process.pid,
      runAfterApp((error) =>
        log.info(strings.log.endingNetworkServiceFailed(error.message)),
      ),
      (line) => log.info(line),
    );
  }
  const stopQuitWatch = watchQuit(
    app,
    () => ({
      windows: BrowserWindow.getAllWindows().length,
      pages: webContents
        .getAllWebContents()
        .map((page) => `${page.getType()} ${page.getURL()}`),
      resources: process.getActiveResourcesInfo(),
    }),
    (line) => log.info(line),
  );
  app.on('child-process-gone', (_event, details) =>
    log.warn(
      strings.log.childGone(details.type, details.reason, details.exitCode),
    ),
  );
  return stopQuitWatch;
}

function createUpdates(
  log: Log,
  windows: AppWindows,
  quitGuard: QuitGuard,
  views: Promise<AppViews>,
  loadUpdater: () => Promise<Updater>,
): Updates {
  return new Updates(
    updateMode(development, process.platform, process.execPath),
    app.getVersion(),
    loadUpdater,
    (message) => {
      if (message.type === 'update' && message.status.kind === 'failed') {
        quitGuard.reset();
      }
      windows.sendToEvery('message', message);
    },
    (notice) => void views.then(({ shell: view }) => view.notify(notice)),
    log,
    (url) => void shell.openExternal(url),
    writesEnded,
    undefined,
    (retry) => {
      if (quitGuard.holds(retry)) {
        const asked = quitGuard.askedWindow;
        if (asked !== undefined) {
          windows.show(asked);
        }
        return false;
      }
      quitGuard.allow();
      return true;
    },
  );
}

function startWatchers({
  log,
  userSettingsFile,
  userSettings,
  view,
  windows,
  quitGuard,
  updates,
  afterFirstPaint,
  commandPlace,
  appliedSettings,
  onAppImageMoved,
}: {
  readonly log: Log;
  readonly userSettingsFile: string;
  readonly userSettings: UserSettings;
  readonly view: Shell;
  readonly windows: AppWindows;
  readonly quitGuard: QuitGuard;
  readonly updates: Updates;
  readonly afterFirstPaint: Promise<void>;
  readonly commandPlace: CommandPlace | undefined;
  readonly appliedSettings: AppliedSettings;
  readonly onAppImageMoved: (moved: (updated: string) => void) => void;
}): void {
  const applySettings = () => {
    log.info(strings.log.settingsChanged);
    for (const problem of userSettings.problems) {
      log.warn(plainOf(problem));
    }
    applyTheme(userSettings.settings.theme);
    windows.updateBackground();
    view.reloadSettings(true);
    windows.regroup();
    appliedSettings.reload();
  };
  tryWatching(log, strings.log.watchingSettingsFailed, () =>
    whileWindowOpen(windows.everyWindow, (ifOpen) =>
      watchSettings(userSettingsFile, () =>
        ifOpen(() => {
          if (userSettings.reload()) {
            applySettings();
          }
        }),
      ),
    ),
  );

  if (development && process.env[`${brand.envPrefix}DEV`]) {
    if (process.connected) {
      process.on('disconnect', () => {
        quitGuard.allow();
        app.quit();
      });
    } else {
      app.quit();
    }
    tryWatching(log, strings.log.watchingBuildFailed, () =>
      reloadOnRebuild(windows.everyWindow, dist, () => {
        try {
          if (
            userSettings.replaceDefaults(
              readDefaults(path.join(dist, 'settings.json')),
            )
          ) {
            applySettings();
          }
        } catch (error) {
          log.error(strings.log.rebuiltDefaultsFailed);
          log.error(error);
        }
      }),
    );
  }
  updates.startAfter(afterFirstPaint);
  if (commandPlace !== undefined) {
    keepCommandPointed(log, commandPlace, onAppImageMoved);
  }
  keepExplorerMenu(log);
}

async function start(
  asked: readonly string[],
  secondInstances: SecondInstanceQueue,
): Promise<void> {
  setKeyPlatform(process.platform);
  let earlyQuit = false;
  let willQuitSeen = false;
  let startingUp = true;
  app.on('before-quit', () => {
    if (startingUp) {
      earlyQuit = true;
    }
  });
  app.once('will-quit', () => {
    earlyQuit = true;
    willQuitSeen = true;
  });

  const profile = app.getPath('userData');
  const envReady = withLoginShellEnv(process.platform, process.env).catch(
    () => undefined,
  );
  const git = startGitLocator(process.platform, process.env, () => envReady);
  const [profileStorage] = await Promise.all([
    openProfile(profile),
    app.whenReady(),
  ]);
  const log = fileLog(
    path.join(app.getPath('logs'), `${brand.name}.log`),
    development,
  );
  tellSlowGitTo((line) => log.warn(line));
  log.info(
    strings.log.started(
      app.getVersion(),
      process.platform,
      process.arch,
      process.versions.electron,
    ),
  );
  process.on('uncaughtException', (error) => log.error(error));
  process.on('unhandledRejection', (reason) => log.error(reason));

  if (earlyQuit) {
    return;
  }
  const { userSettings, state, storage } = profileStorage;
  for (const problem of userSettings.problems) {
    log.warn(plainOf(problem));
  }
  for (const problem of state.problems) {
    log.warn(plainOf(problem));
  }
  applyTheme(userSettings.settings.theme);

  const archiveWork = workFolders(
    archivesFolder(
      process.platform,
      development,
      app.commandLine.getSwitchValue('user-data-dir'),
      os.homedir(),
      process.env,
    ),
  );
  const views = Promise.withResolvers<AppViews>();
  serveApp(dist, () => userSettings.settings, views.promise);
  setMenu();

  const lazyUpdater = createLazyAutoUpdater(log);
  let appImagePath = runsAsAppImage(process.execPath, process.env)
    ? process.env.APPIMAGE
    : undefined;
  if (appImagePath !== undefined) {
    lazyUpdater.onAppImageMoved((moved: string) => {
      appImagePath = moved;
    });
  }

  const handles: QuitHandles = {
    asking: undefined,
    patterns: undefined,
    appliedSettings: undefined,
    activeTerminal: undefined,
    activeCommander: undefined,
  };
  let stopQuitWatch: (() => void) | undefined;
  const quitGuard = new QuitGuard(
    () => handles.asking,
    undefined,
    () => stopQuitWatch?.(),
  );
  powerMonitor.on('shutdown', () => quitGuard.systemEnding());
  const windows = new AppWindows({
    log,
    dist,
    development,
    storage,
    state,
    settings: () => userSettings.settings,
    quitGuard,
    views: views.promise,
    asking: () => handles.asking,
  });
  startingUp = false;
  app.on('before-quit', () => {
    windows.cancelDrag();
    quitGuard.quitStarts();
  });
  app.once('will-quit', () => {
    windows.cancelFirstPaint();
  });
  nativeTheme.on('updated', () => windows.updateBackground());
  windows.listen();
  void windows.openLaidOut();
  stopQuitWatch = attachAppLifecycle({
    log,
    windows,
    views: views.promise,
    archiveWork,
    profileStorage,
    handles,
    secondInstances,
    execPath: () => appImagePath,
  });
  const stoppedStarting = () => willQuitSeen || quitGuard.quits;

  const chooseFolders = async (
    options: Electron.OpenDialogOptions,
  ): Promise<Electron.OpenDialogReturnValue> => {
    const parent = windows.focusedWindow();
    return parent === undefined
      ? dialog.showOpenDialog(options)
      : dialog.showOpenDialog(parent, options);
  };

  let elevated: Elevation | undefined;
  const checkingElevation = runsElevated(process.platform);

  const commandPlace = commandPlaceOf({
    platform: process.platform,
    packaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    home: os.homedir(),
    appImage: appImagePath,
  });
  const updates = createUpdates(
    log,
    windows,
    quitGuard,
    views.promise,
    lazyUpdater.load,
  );
  const distribution =
    process.platform === 'linux' ? distributionName() : undefined;
  const system = systemOf({
    platform: process.platform,
    release: os.release(),
    arch: process.arch,
    systemVersion: process.getSystemVersion(),
    ...(distribution !== undefined && { distribution }),
  });
  const viewedFiles = viewedFilesFolder(
    process.platform,
    development,
    app.commandLine.getSwitchValue('user-data-dir'),
    os.homedir(),
    process.env,
  );
  const viewedRoots = viewedRootsOf(storage.savedTabs);
  if (state.readable) {
    await Promise.all(
      [...new Set([viewedFiles, path.join(profile, 'viewed-files')])].map(
        (copies) => removeUnviewedCopies(copies, viewedRoots),
      ),
    );
    if (stoppedStarting()) {
      return;
    }
  }
  keepGitRunningWhile(() => userSettings.settings.tools.git.keepGitRunning);
  const patterns = patternWorker(dist);
  handles.patterns = patterns;
  const appliedSettings = new AppliedSettings({
    tell: ({ theme }, reloading) => {
      applyTheme(theme);
      windows.updateBackground();
      void views.promise.then(({ shell: view }) =>
        view.reloadSettings(reloading),
      );
      windows.regroup();
    },
    reload: () => windows.everyWindow.webContents.reloadIgnoringCache(),
    held: () =>
      handles.activeCommander?.changingFiles() === true ||
      quitGuard.askedWindow !== undefined ||
      quitGuard.quits,
  });
  handles.appliedSettings = appliedSettings;
  const built = buildAppTools({
    log,
    dist,
    development,
    profile,
    ...profileStorage,
    appliedSettings,
    archiveWork,
    viewedFiles,
    patterns,
    git,
    envReady,
    chooseFolders,
    windows,
    updates,
    quitGuard,
    system,
    awakeSystem: {
      idleSeconds: () => powerMonitor.getSystemIdleTime(),
      isLocked: () =>
        powerMonitor.getSystemIdleState(idleThresholdSeconds) === 'locked',
      power: powerEventsOf(powerMonitor),
      isTrustedAccessibilityClient: (prompt) =>
        systemPreferences.isTrustedAccessibilityClient(prompt),
    },
    elevated: () => elevated,
    commandPlace,
  });
  handles.activeTerminal = built.terminal;
  handles.activeCommander = built.commander;
  if (!git.pending) {
    logGit(log, git.git);
  } else {
    void git.settled().then((initial) => {
      if (!stoppedStarting() && initial.kind !== 'found') {
        logGit(log, initial);
      }
    });
  }
  git.whenFound((found) => {
    if (stoppedStarting()) {
      return;
    }
    logGit(log, found);
    windows.sendToEvery('message', {
      type: 'about',
      ...built.shellHost.about(),
    });
  });
  void checkingElevation.then((found) => {
    elevated = found;
    if (found !== undefined && !stoppedStarting()) {
      windows.sendToEvery('message', {
        type: 'about',
        ...built.shellHost.about(),
      });
    }
  });
  void archiveWork.clearEnded().then(
    (keptCopies) => {
      if (stoppedStarting()) {
        return;
      }
      for (const kept of keptCopies) {
        built.shell.notify({
          level: 'error',
          message: strings.commander.copyKept(kept.copy, kept.archive),
        });
      }
    },
    (error: unknown) => log.error(error),
  );
  if (asked.length > 0) {
    void built.shell.openPaths(asked);
  }
  views.resolve({
    shell: built.shell,
    git: built.git,
    commander: built.commander,
    viewer: built.viewer,
    editor: built.editor,
    diff: built.diff,
    http: built.http,
    paint: built.paint,
  });
  handles.asking = built.shell;
  built.shell.start();
  windows.syncFocus(built.shell);
  startWatchers({
    log,
    userSettingsFile: profileStorage.userSettingsFile,
    userSettings,
    view: built.shell,
    windows,
    quitGuard,
    updates,
    afterFirstPaint: windows.afterFirstPaint(),
    commandPlace,
    appliedSettings,
    onAppImageMoved: lazyUpdater.onAppImageMoved,
  });
}

function logGit(log: Log, git: GitSearch): void {
  if (git.kind === 'found') {
    log.info(strings.log.usingGit(git.version, git.path));
  } else {
    log.warn(plainOf(needsGit(git)));
  }
}

function distributionName(): string | undefined {
  try {
    return prettyName(fs.readFileSync('/etc/os-release', 'utf8'));
  } catch {
    return undefined;
  }
}

function applyTheme(theme: Theme): void {
  nativeTheme.themeSource = theme === 'auto' ? 'system' : theme;
}

function setMenu(): void {
  Menu.setApplicationMenu(
    process.platform === 'darwin'
      ? Menu.buildFromTemplate([
          { role: 'appMenu' },
          { role: 'editMenu' },
          {
            label: strings.menus.view,
            submenu: [
              { role: 'reload' },
              { role: 'forceReload' },
              { role: 'toggleDevTools' },
              { type: 'separator' },
              { role: 'togglefullscreen' },
            ],
          },
          { role: 'windowMenu' },
        ])
      : null,
  );
}

function tryWatching(log: Log, failed: string, watch: () => void): void {
  try {
    watch();
  } catch (error) {
    log.error(failed);
    log.error(error);
  }
}
