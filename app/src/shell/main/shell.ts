import { messageOf } from '../../lib/shared/errors';
import { isRecord, ownPropertyOf } from '../../lib/shared/objects';
import type { Log } from '../../lib/main/log';
import { isLocalShare, shareServerOf } from '../../lib/main/paths';
import { answerPathFacts, runPathCommand } from './pathMenus';
import type { Visit } from './dragEvents';
import { InFlight } from '../../lib/main/inFlight';
import { gpuAnswers } from './gpuAnswers';
import {
  shellToHostDecoder,
  type ShellToHost,
  type ToWebview,
} from '../shared/protocol';
import { strings } from '../../lib/shared/strings';
import {
  backgroundTools as backgroundToolIds,
  isTool,
  tools as toolIds,
  type ToolId,
} from '../shared/tools';
import { isPersistedTab, type Storage } from './storage';
import { TabHistory } from './tabHistory';
import { activeTabOf } from './windows';
import { OpenWithQueue } from './openWithQueue';
import { CommandOffer } from './commandOffer';
import type { ShellHost } from './host';
import { Pages } from './pages';
import { TabMoves } from './tabMoves';
import { Closing } from './closing';
import { Tabs } from './tabs';
import { TabViews } from './tabViews';
import {
  savedViewsOf,
  ViewSaver,
  viewsToSave,
  type ViewVersions,
} from './savedViews';
import type {
  BackgroundShellAccess,
  BackgroundTools,
  Notice,
  Page,
  ShellAccess,
  Tools,
} from './toolContract';
import { taskbarBadgeOf } from './taskbarBadge';

export type { ShellHost };

export interface Connection {
  receive(message: unknown): Promise<void>;
  dropped(files: unknown, tool: unknown, message: unknown): Promise<void>;
  refresh(): Promise<void>;
  dispose(): void;
}

const closedPage: Page = { post: () => undefined, disposed: true };

export class Shell {
  private readonly pages: Pages;
  private lastPageLog: string | undefined;
  private readonly openedShares = new Set<string>();
  private readonly inFlight = new InFlight();
  private readonly history = new TabHistory();
  private readonly choosing: OpenWithQueue;
  private readonly command: CommandOffer;
  private readonly moves: TabMoves;
  private readonly closing: Closing;
  private readonly tabs: Tabs;
  private readonly views: TabViews;
  private readonly viewSaver: ViewSaver;
  private reloadingSettings = false;
  private readonly reloadingPages = new WeakSet<Page>();
  private readonly gpu = gpuAnswers({
    none: () => this.host.quitWithoutGpu(),
    lost: () =>
      this.pages.notice(undefined, {
        level: 'error',
        message: strings.common.gpuLost,
      }),
  });

  constructor(
    private readonly log: Log,
    private readonly storage: Storage,
    private readonly host: ShellHost,
    private readonly tools: Tools,
    private readonly backgroundTools?: BackgroundTools,
  ) {
    this.pages = new Pages(storage, tools);
    this.viewSaver = new ViewSaver(() => {
      void this.saveViews();
    });
    this.views = new TabViews(
      (page, tab) =>
        this.pages.windowOf(page).tabs.some((each) => each.id === tab),
      () => this.pages.all(),
      () => this.viewSaver.changed(),
    );
    this.views.restore(
      savedViewsOf(
        storage.savedViews,
        new Map(storage.savedTabs.map((tab) => [tab.id, tab.tool])),
        this.viewVersions,
      ),
    );
    this.tabs = new Tabs(storage, tools, this.pages, this.history, this.views, {
      showWindow: (window) => host.showWindow(window),
      closeWindow: (window) => host.closeWindow(window),
      save: (saving) => this.save(saving),
    });
    this.closing = new Closing(storage, tools, this.pages, backgroundTools);
    this.moves = new TabMoves(storage, host, this.pages, this.history, {
      show: (page, tab) => this.tabs.show(page, tab),
      release: (page, tab) => this.views.release(page, tab),
      save: (saving) => this.save(saving),
    });
    this.choosing = new OpenWithQueue(tools, {
      get platform() {
        return host.platform;
      },
      activeTab: (page) => this.pages.activeTab(page),
      notice: (page, notice) => this.pages.notice(page, notice),
      pathFacts: (path) => host.pathFacts(path),
      allowedShare: (server) => this.allowsShare(server),
    });
    this.command = new CommandOffer({
      shellHost: host,
      storage,
      log,
      notice: (page, notice) => this.pages.notice(page, notice),
      save: (saving) => this.save(saving),
    });
    const access: ShellAccess = {
      page: () => this.pages.focused(),
      openingPage: () => this.pages.opening(),
      pages: () => this.pages.all(),
      current: (page) => this.pages.current(page),
      tabs: () => this.storage.savedTabs,
      shows: (tool, file) => this.tabs.shows(tool, file),
      tabsOf: (page) => this.pages.windowOf(page).tabs,
      active: (page) => this.pages.activeTab(page),
      holds: (page, tab) =>
        this.pages.windowOf(page).tabs.some((each) => each.id === tab),
      releasing: (page, tab) => this.views.isReleasing(page, tab),
      shown: () =>
        this.storage.layout.flatMap((window) => {
          const tab = activeTabOf(window);
          return tab === undefined
            ? []
            : [{ page: this.pages.of(window.id), tab }];
        }),
      open: (page, tool, roots, reuse) =>
        this.tabs.open(page, tool, roots, reuse),
      openView: (page, file, version) =>
        this.tabs.open(
          page,
          'viewer',
          [file],
          true,
          version === undefined ? {} : { version },
        ),
      openEdit: (page, file) => this.tabs.open(page, 'editor', [file], true),
      openCompare: (page, compare) =>
        this.tabs.open(page, 'diff', [undefined], true, { compare }),
      openFolders: (page, tool, folders) =>
        this.tools[tool].open(page, folders),
      setRoot: (tab, root) => this.tabs.setRoot(tab, root),
      setVersion: (tab, root, version) =>
        this.tabs.setVersion(tab, root, version),
      setCompare: (tab, compare) => this.tabs.setCompare(tab, compare),
      visited: (folder) => {
        for (const tool of toolIds) {
          this.tools[tool].visited(folder);
        }
      },
      recentFolders: () => this.storage.recentFolders,
      postTabs: (page) => this.pages.postTabs(page),
      notice: (page, notice) => this.pages.notice(page, notice),
      track: (work) => this.inFlight.track(work),
      idle: () => this.idle(),
    };
    for (const tool of toolIds) {
      this.tools[tool].attach(access);
    }
    const backgroundAccess: BackgroundShellAccess = {
      notice: (notice, options) => {
        const live = this.pages.shown();
        if (
          this.reloadingSettings ||
          (options?.duringReload === true &&
            (live === undefined || this.reloadingPages.has(live)))
        ) {
          this.pages.queueNotice(notice);
        } else {
          this.pages.notice(undefined, notice);
        }
      },
      openView: (file) =>
        this.tabs.open(this.pages.opening(), 'viewer', [file], true),
    };
    for (const tool of backgroundToolIds) {
      this.backgroundTools?.[tool].attach(backgroundAccess);
    }
  }

  windows(): readonly string[] {
    return this.storage.layout.map((window) => window.id);
  }

  connect(window: string, post: (message: ToWebview) => void): Connection {
    const page = {
      post: (message: ToWebview) => {
        if (!page.disposed) {
          post(message);
        }
      },
      disposed: false,
    };
    this.pages.connected(page, window);
    return {
      receive: (message) => {
        if (!isRecord(message)) {
          return Promise.resolve();
        }
        if (ownPropertyOf(message, 'type') === 'tool') {
          const tool = ownPropertyOf(message, 'tool');
          if (!isTool(tool)) {
            return Promise.resolve();
          }
          const inner = ownPropertyOf(message, 'message');
          const innerType = ownPropertyOf(inner, 'type');
          return this.inFlight.track(
            this.receiveTool(tool, page, inner).catch((error: unknown) => {
              this.log.error(
                strings.log.handlingFailed(
                  typeof innerType === 'string' ? innerType : 'tool',
                ),
              );
              this.log.error(error);
              this.pages.notice(page, {
                level: 'error',
                message: messageOf(error),
              });
            }),
          );
        }
        const decoded = shellToHostDecoder.decode(message);
        if (decoded === undefined) {
          return Promise.resolve();
        }
        return this.inFlight.track(
          this.handle(decoded, page).catch((error: unknown) => {
            this.log.error(strings.log.handlingFailed(decoded.type));
            this.log.error(error);
            this.pages.notice(page, {
              level: 'error',
              message: messageOf(error),
            });
          }),
        );
      },
      dropped: (files, tool, message) => {
        if (!isTool(tool) || this.tools[tool].dropped === undefined) {
          return Promise.resolve();
        }
        return this.inFlight.track(
          this.receiveDrop(tool, page, files, message).catch(
            (error: unknown) => {
              this.log.error(error);
              this.pages.notice(page, {
                level: 'error',
                message: messageOf(error),
              });
            },
          ),
        );
      },
      refresh: () => {
        const tab = this.pages.activeTab(page);
        return tab === undefined
          ? Promise.resolve()
          : this.inFlight.track(this.tools[tab.tool].refreshShown(page));
      },
      dispose: () => {
        page.disposed = true;
        this.closing.gone(page);
        this.views.gone(page);
        for (const tool of toolIds) {
          this.tools[tool].hide(page);
        }
        this.host.drag(window, { kind: 'drop' });
        this.pages.disconnected(page, window);
      },
    };
  }

  openPaths(paths: readonly string[]): Promise<void> {
    this.log.info(strings.log.openingAsked(paths.join(', ')));
    for (const each of paths) {
      const server = shareServerOf(each);
      if (server !== undefined) {
        this.openedShares.add(server);
      }
    }
    this.choosing.ask(paths);
    const page = this.pages.focused();
    if (page === undefined || page.disposed) {
      return Promise.resolve();
    }
    return this.inFlight.track(
      this.choosing.showAsked(page).catch((error: unknown) => {
        this.log.error(strings.log.openingAskedFailed);
        this.log.error(error);
      }),
    );
  }

  start(): void {
    for (const tool of backgroundToolIds) {
      this.backgroundTools?.[tool].start();
    }
  }

  reloadSettings(reloading: boolean): void {
    for (const message of this.settingMessages()) {
      this.pages.postToAll(message);
    }
    for (const tool of toolIds) {
      this.tools[tool].reloadSettings();
    }
    if (reloading) {
      for (const page of this.pages.all()) {
        this.reloadingPages.add(page);
      }
    }
    this.reloadingSettings = reloading;
    try {
      for (const tool of backgroundToolIds) {
        this.backgroundTools?.[tool].reloadSettings(reloading);
      }
    } finally {
      this.reloadingSettings = false;
    }
  }

  async quitWaits(ends = true): Promise<void> {
    await Promise.all([
      ...toolIds.map((tool) => this.tools[tool].quitWaits?.()),
      ...(ends ? backgroundToolIds : []).map((tool) =>
        this.backgroundTools?.[tool].quitWaits?.(),
      ),
    ]);
  }

  quit(): void {
    this.viewSaver.flush();
    for (const tool of toolIds) {
      this.tools[tool].quit();
    }
    for (const tool of backgroundToolIds) {
      this.backgroundTools?.[tool].quit();
    }
  }

  private allowsShare(server: string): boolean {
    if (isLocalShare(server) || this.openedShares.has(server)) {
      return true;
    }
    for (const tab of this.storage.savedTabs) {
      const tool = this.tools[tab.tool];
      const paths = [
        tab.root,
        tab.compare?.old,
        tab.compare?.new,
        tool.pathOf(tab),
        ...(tool.pathsOf?.(tab) ?? []),
      ];
      if (
        paths.some(
          (each) => each !== undefined && shareServerOf(each) === server,
        )
      ) {
        return true;
      }
    }
    return false;
  }

  private readonly viewVersions: ViewVersions = (tool) =>
    this.tools[tool].viewVersion;

  private saveViews(): Promise<void> {
    const tools = new Map(
      this.storage.savedTabs
        .filter(isPersistedTab)
        .map((tab) => [tab.id, tab.tool]),
    );
    return this.storage.setSavedViews(
      viewsToSave(
        this.views.entries().flatMap(([tab, view]) => {
          const tool = tools.get(tab);
          return tool === undefined ? [] : [[tab, { tool, view }] as const];
        }),
        this.viewVersions,
      ),
    );
  }

  idle(): Promise<void> {
    return this.inFlight.settled();
  }

  asksBeforeQuit(): boolean {
    return this.closing.asksBeforeQuit();
  }

  askToQuit(): string | undefined {
    return this.closing.askToQuit();
  }

  notify(notice: Notice): void {
    this.pages.notice(undefined, notice);
  }

  focus(window: string): void {
    this.pages.focus(window);
  }

  asksBeforeClosing(window: string): boolean {
    return this.closing.asksBeforeClosing(window);
  }

  unsavedInWindow(window: string): readonly string[] {
    return this.closing.unsavedInWindow(window);
  }

  askToCloseWindow(window: string): boolean {
    return this.closing.askToCloseWindow(window);
  }

  saveWindow(window: string): Promise<boolean> {
    const closing = this.storage.layout.find((each) => each.id === window);
    if (closing === undefined) {
      return Promise.resolve(true);
    }
    return this.inFlight.track(
      this.closing.savedAll(
        this.pages.detachedFor(window),
        closing.tabs,
        false,
      ),
    );
  }

  discardWindow(window: string): void {
    const closing = this.storage.layout.find((each) => each.id === window);
    if (closing === undefined) {
      return;
    }
    for (const tab of closing.tabs) {
      this.tools[tab.tool].unsaved?.discard(tab);
    }
  }

  closeWindow(window: string): void {
    const { storage } = this;
    const closing = storage.layout.find((each) => each.id === window);
    if (closing === undefined || storage.layout.length < 2) {
      return;
    }
    this.moves.rememberWindow(window);
    this.save(
      storage.setLayout(storage.layout.filter((each) => each !== closing)),
    );
    const page = this.pages.of(window) ?? closedPage;
    this.closing.gone(page);
    for (const tab of closing.tabs) {
      this.tabs.rememberId(tab.id);
      this.history.forget(tab.id);
      this.tools[tab.tool].closed(page, tab);
      this.views.drop(tab.id);
    }
    this.pages.postWindows();
  }

  tearOff(tab: string, into: string): Promise<boolean> {
    return this.moves.tearOff(tab, into);
  }

  moveTab(tab: string, into: string, index: number): Promise<void> {
    return this.moves.moveTab(tab, into, index);
  }

  visit(window: string, visit: Visit | undefined): void {
    this.moves.visit(window, visit);
  }

  private async receiveTool(
    tool: ToolId,
    page: Page,
    inner: unknown,
  ): Promise<void> {
    if (!this.pages.laidOut(this.pages.windowOf(page).id)) {
      return;
    }
    await this.tools[tool].receive(page, inner);
  }

  private async receiveDrop(
    tool: ToolId,
    page: Page,
    files: unknown,
    message: unknown,
  ): Promise<void> {
    await this.tools[tool].dropped?.(page, files, message);
  }

  private async handle(message: ShellToHost, page: Page): Promise<void> {
    const { storage, host } = this;
    switch (message.type) {
      case 'ready':
        await this.ready(page);
        return;
      case 'openSettings':
        await this.tabs.open(
          page,
          'editor',
          [await host.userSettingsFile()],
          true,
        );
        return;
      case 'openSetting':
        await this.tools.settings.open(page, [message.path]);
        return;
      case 'openDefaultSettings':
        await this.tabs.open(
          page,
          'editor',
          [await host.defaultSettingsFile()],
          true,
        );
        return;
      case 'installTerminalCommand':
        await this.command.install(page);
        return;
      case 'gpu':
        this.gpu(message.drawing);
        return;
      case 'checkForUpdates':
        host.checkForUpdates();
        return;
      case 'installUpdate':
        host.installUpdate();
        return;
      case 'quit':
        await this.closing.confirmQuit(
          page,
          message.save === true,
          message.discard === true,
          host,
          () => this.quitWaits(),
        );
        return;
      case 'cancelQuit':
        if (this.closing.cancelQuit(page)) {
          host.cancelQuit?.();
        }
        return;
      case 'quitApp': {
        const window = this.pages.windowOf(page);
        if (!this.pages.laidOut(window.id)) {
          return;
        }
        this.pages.focus(window.id);
        host.quitApp();
        return;
      }
      case 'closeWindow':
        await this.closing.confirmCloseWindow(
          page,
          message.save === true,
          host,
          (ends) => this.quitWaits(ends),
        );
        return;
      case 'cancelCloseWindow':
        this.closing.cancelCloseWindow(page);
        return;
      case 'newWindow':
      case 'moveTabToWindow':
      case 'tearTab':
      case 'dragTabTo':
      case 'dropTab':
      case 'cancelTabDrag':
      case 'tabStrip':
      case 'visitIndex':
      case 'moveTab':
        await this.moves.receive(page, message);
        return;
      case 'copyText':
        host.copyText(message.text);
        return;
      case 'taskbarBadge': {
        const window = this.pages.windowOf(page);
        host.badgeTaskbar(
          window.id,
          taskbarBadgeOf(message.tool, message.png, window.tabs),
        );
        return;
      }
      case 'partLooks':
        page.post({
          type: 'partLooks',
          looks: await host.partLooks(message.paths),
        });
        return;
      case 'pathFacts':
        await answerPathFacts(page, message, host, (server) =>
          this.allowsShare(server),
        );
        return;
      case 'pathCommand':
        await runPathCommand(
          page,
          message,
          host,
          this.tools,
          {
            view: (at, file) => this.tabs.open(at, 'viewer', [file], true),
            edit: (at, file) => this.tabs.open(at, 'editor', [file], true),
            notice: (at, notice) => this.pages.notice(at, notice),
          },
          (server) => this.allowsShare(server),
        );
        return;
      case 'log':
        if (message.message !== this.lastPageLog) {
          this.lastPageLog = message.message;
          this.log[message.level](strings.log.webview(message.message));
        }
        return;
      case 'selectTab': {
        const window = this.pages.windowOf(page);
        const tab = window.tabs.find((each) => each.id === message.tab);
        if (
          tab === undefined ||
          (tab.id === window.active &&
            this.pages.of(window.id) === page &&
            this.tools[tab.tool].shows(page, tab))
        ) {
          return;
        }
        await this.tabs.show(page, tab.id);
        return;
      }
      case 'pinTab':
        this.tabs.setPinned(page, message.tab, message.pinned);
        return;
      case 'closeTab': {
        const closing = this.pages
          .windowOf(page)
          .tabs.filter((tab) => tab.id === message.tab);
        if (
          message.save !== true &&
          message.discard !== true &&
          closing.some((tab) => this.tools[tab.tool].unsaved?.has(tab) === true)
        ) {
          this.pages.postTabs(page);
          page.post({ type: 'confirmCloseTab', tab: message.tab });
          return;
        }
        if (
          message.save === true &&
          !(await this.closing.savedAll(page, closing))
        ) {
          return;
        }
        await this.tabs.close(page, message.tab);
        return;
      }
      case 'preloadTab': {
        const window = this.pages.windowOf(page);
        const tab = window.tabs.find((each) => each.id === message.tab);
        if (tab !== undefined && tab.id !== window.active) {
          await this.tools[tab.tool].preload(page, tab);
        }
        return;
      }
      case 'keepView':
        this.views.keep(page, message.tab, message.view);
        return;
      case 'released':
        this.views.released(page, message.tab, message.view);
        return;
      case 'setTextView':
        if (!this.pages.laidOut(this.pages.windowOf(page).id)) {
          return;
        }
        this.save(storage.setTextView(message.view));
        this.pages.postToAll({ type: 'textView', view: storage.textView });
        return;
      case 'setImageView':
        if (!this.pages.laidOut(this.pages.windowOf(page).id)) {
          return;
        }
        this.save(storage.setImageView(message.view));
        this.pages.postToAll({ type: 'imageView', view: storage.imageView });
        return;
      case 'newTab':
        await this.tools[message.tool].newTab(page);
        return;
      case 'openWith':
        await this.choosing.openWith(page);
        return;
      case 'openIn':
        await this.choosing.openIn(page, message.path);
        return;
      default:
        return message satisfies never;
    }
  }

  private settingMessages(): readonly ToWebview[] {
    const { storage } = this;
    return [
      { type: 'dateFormat', format: storage.dateFormat },
      { type: 'fileColors', groups: storage.fileColors },
      {
        type: 'scrolling',
        wheelRows: storage.wheelRows,
        smooth: storage.smoothScrolling,
        smoothSnap: storage.smoothSnap,
      },
      {
        type: 'hints',
        tipDelay: storage.tipDelay,
        characterTipDelay: storage.characterTipDelay,
        noticeTimes: storage.noticeTimes,
      },
      { type: 'textView', view: storage.textView },
      { type: 'imageView', view: storage.imageView },
      { type: 'captureShortcut', shortcut: storage.captureShortcut },
      { type: 'sizerShortcut', shortcut: storage.sizerShortcut },
    ];
  }

  private async ready(page: Page): Promise<void> {
    const { host } = this;
    for (const message of this.settingMessages()) {
      page.post(message);
    }
    page.post({ type: 'update', status: host.updateStatus() });
    page.post({ type: 'about', ...host.about() });
    page.post({ type: 'tearsOff', allowed: host.tearsOff() });
    page.post({
      type: 'terminalCommand',
      installable: host.canInstallCommand(),
    });
    const window = this.pages.windowOf(page);
    const laidOut = this.pages.laidOut(window.id);
    if (laidOut) {
      this.tellProblems(page);
    }
    this.views.ready(page);
    for (const tool of toolIds) {
      this.tools[tool].ready(page);
    }
    this.pages.showing(window.id, page);
    this.tabs.forgetShown(page);
    await this.tabs.show(page, window.active);
    if (laidOut) {
      await this.choosing.showAgain(page);
    }
  }

  private tellProblems(page: Page): void {
    const { storage, host } = this;
    if (host.canInstallCommand() && !storage.commandOffered) {
      void this.inFlight.track(this.command.offer(page));
    }
    for (const problem of host.settingsProblems()) {
      page.post({
        type: 'notice',
        level: 'error',
        message: strings.messages.settingsProblem(problem),
      });
    }
    for (const problem of host.stateProblems()) {
      page.post({ type: 'notice', level: 'error', message: problem });
    }
  }

  private save(saving: Promise<void>): void {
    void saving.catch((error: unknown) => {
      this.log.error(strings.log.savingFailed);
      this.log.error(error);
    });
  }
}
