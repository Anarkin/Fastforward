import type { Log } from '../lib/main/log';
import type { PatternSearch } from '../lib/main/patternSearch';
import type { RecoveryCopies } from '../lib/main/recoveryCopies';
import type { Sentence } from '../lib/shared/sentences';
import { Shell } from '../shell/main/shell';
import type { JsonFileStore } from '../shell/main/stateFile';
import type { Storage } from '../shell/main/storage';
import type { UserSettings } from '../shell/main/userSettings';
import type { CommanderTool } from '../tools/commander/main/tool';
import type { workFolders } from '../tools/commander/main/workFolders';
import type { DiffTool } from '../tools/diff/main/tool';
import type { EditorTool } from '../tools/editor/main/tool';
import type { GitTool } from '../tools/git/main/tool';
import type { HttpTool } from '../tools/http/main/tool';
import type { PaintTool } from '../tools/paint/main/tool';
import type { TerminalTool } from '../tools/terminal/main/tool';
import type { PdfPlaces } from '../tools/viewer/main/pdfPlaces';
import type { ViewerTool } from '../tools/viewer/main/tool';
import type { AppWindows } from './appWindows';
import { awakeToolOf, type AwakeSystem } from './awakeHost';
import { canvasToolOf } from './canvasHost';
import { captureToolOf } from './captureHost';
import { globalHotkeyHub } from './globalHotkeys';
import { sizerToolOf } from './sizerHost';
import { commanderToolOf } from './commanderHost';
import { diffToolOf } from './diffHost';
import { editorToolOf } from './editorHost';
import type { Elevation } from '../shell/shared/protocol';
import { gitToolOf } from './gitHost';
import { httpToolOf } from './httpHost';
import { paintToolOf } from './paintHost';
import type { GitLocator } from '../tools/git/main/gitLocator';
import type { QuitGuard } from './quitGuard';
import type { SettingsTool } from '../tools/settings/main/tool';
import type { AppliedSettings } from './settingsApplied';
import { settingsToolOf } from './settingsHost';
import { shellHostOf } from './shellHost';
import type { CommandPlace } from './terminalCommand';
import { terminalToolOf } from './terminalHost';
import type { Updates } from './updates';
import { viewerToolOf } from './viewerHost';

export interface AppViews {
  readonly shell: Shell;
  readonly git: GitTool;
  readonly commander: CommanderTool;
  readonly viewer: ViewerTool;
  readonly editor: EditorTool;
  readonly diff: DiffTool;
  readonly http: HttpTool;
  readonly paint: PaintTool;
}

export interface BuiltTools extends AppViews {
  readonly terminal: TerminalTool;
  readonly settings: SettingsTool;
  readonly shellHost: ReturnType<typeof shellHostOf>;
}

export function buildAppTools({
  log,
  dist,
  development,
  profile,
  userSettingsFile,
  defaultSettingsCopy,
  userSettings,
  appliedSettings,
  state,
  storage,
  untoldStateProblems,
  pdfPlaces,
  recovery,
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
  awakeSystem,
  elevated,
  commandPlace,
}: {
  readonly log: Log;
  readonly dist: string;
  readonly development: boolean;
  readonly profile: string;
  readonly userSettingsFile: string;
  readonly defaultSettingsCopy: string;
  readonly userSettings: UserSettings;
  readonly appliedSettings: AppliedSettings;
  readonly state: JsonFileStore;
  readonly storage: Storage;
  readonly untoldStateProblems: Sentence[];
  readonly pdfPlaces: PdfPlaces;
  readonly recovery: RecoveryCopies;
  readonly archiveWork: ReturnType<typeof workFolders>;
  readonly viewedFiles: string;
  readonly patterns: PatternSearch;
  readonly git: GitLocator;
  readonly envReady?: Promise<void>;
  readonly chooseFolders: (
    options: Electron.OpenDialogOptions,
  ) => Promise<Electron.OpenDialogReturnValue>;
  readonly windows: AppWindows;
  readonly updates: Updates;
  readonly quitGuard: QuitGuard;
  readonly system: string;
  readonly awakeSystem: AwakeSystem;
  readonly elevated: () => Elevation | undefined;
  readonly commandPlace: CommandPlace | undefined;
}): BuiltTools {
  const gitTool = gitToolOf({
    log,
    git,
    userSettings,
    state,
    viewedFiles,
    chooseFolders,
    patterns,
  });
  const terminalTool = terminalToolOf({
    log,
    dist,
    profile,
    userSettings,
    state,
    ...(envReady !== undefined && { envReady }),
    chooseFolders,
  });
  const commanderTool = commanderToolOf({
    log,
    dist,
    development,
    userSettings,
    state,
    git,
    gitTool,
    windows,
    archiveWork,
    viewedFiles,
    patterns,
    editRefusal: (file, named) => editorTool.refusal(file, named),
    viewFound: (page, file, search) => viewerTool.viewFound(page, file, search),
  });
  const httpTool = httpToolOf({
    userSettings,
    patterns,
    chooseFolders,
  });
  const paintTool = paintToolOf({
    userSettings,
    state,
    commanderTool,
  });
  const editorTool = editorToolOf({
    userSettings,
    git,
    defaultSettingsCopy,
    commanderTool,
    viewEdited: (page, file, at) => viewerTool.viewEdited(page, file, at),
    compareHistory: (page, file) => diffTool.open(page, [file]),
    openHttp: (page, file, text, at) =>
      httpTool.openFromEditor(page, file, text, at),
    recovery,
  });
  const shellHost = shellHostOf({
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
    editRefusal: (file) => editorTool.refusal(file),
  });
  const diffTool = diffToolOf({
    log,
    userSettings,
    git,
    gitTool,
    viewedFiles,
    closed: (file) => commanderTool.viewClosed(file),
  });
  const viewerTool = viewerToolOf({
    pdfPlaces,
    commanderTool,
    editorTool,
    gitTool,
    diffTool,
    patterns,
    viewedFiles,
  });
  const hotkeys = globalHotkeyHub(process.platform, dist);
  const awakeTool = awakeToolOf({
    log,
    userSettings,
    system: awakeSystem,
  });
  const captureTool = captureToolOf({
    log,
    dist,
    userSettings,
    windows,
    paintTool,
    quitGuard,
    ...(hotkeys !== undefined && { hotkey: hotkeys.slot() }),
  });
  const sizerTool = sizerToolOf({
    log,
    dist,
    userSettings,
    windows,
    system: awakeSystem,
    ...(hotkeys !== undefined && { hotkeyHub: hotkeys }),
  });
  const settingsTool = settingsToolOf({ userSettings, appliedSettings });
  const view = new Shell(
    log,
    storage,
    shellHost,
    {
      terminal: terminalTool,
      commander: commanderTool,
      git: gitTool,
      viewer: viewerTool,
      editor: editorTool,
      canvas: canvasToolOf(recovery, userSettings),
      http: httpTool,
      paint: paintTool,
      diff: diffTool,
      settings: settingsTool,
    },
    { awake: awakeTool, capture: captureTool, sizer: sizerTool },
  );
  return {
    shell: view,
    git: gitTool,
    commander: commanderTool,
    viewer: viewerTool,
    editor: editorTool,
    diff: diffTool,
    http: httpTool,
    paint: paintTool,
    terminal: terminalTool,
    settings: settingsTool,
    shellHost,
  };
}
