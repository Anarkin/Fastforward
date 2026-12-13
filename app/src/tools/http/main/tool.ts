import * as path from 'node:path';
import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import type { PagedToHost } from '../../../components/viewer/shared/protocol';
import type { PatternSearch } from '../../../lib/main/patternSearch';
import { isHttpFile } from '../../../lib/shared/httpFiles';
import { isRecord } from '../../../lib/shared/objects';
import { strings } from '../../../lib/shared/strings';
import {
  postTool,
  unattachedShell,
  type Page,
  type ShellAccess,
  type Tab,
  type TabName,
  type Tool,
} from '../../../shell/main/toolContract';
import {
  emptyRequestDraft,
  tabTitleOf,
  withoutFile,
  type RequestDraft,
  type RequestOptions,
} from '../shared/model';
import {
  decodeHttpToHost,
  isPagedMessage,
  viewVersion,
  type HttpSessionView,
  type HttpToWebview,
  type RawEditorState,
} from '../shared/protocol';
import { formatPrettyBytes } from './formatting';
import { parseHttpAtCursor } from './parser';
import {
  buildStoredResponse,
  handlePagedResponseMessage,
  rebuildPrettyResponse,
  serveStoredPreview,
  type StoredResponse,
} from './responseRecords';
import { SendFailure, type HttpSender } from './sender';
import {
  draftExceedsBudget,
  encodingFromContentType,
  formatSendFailure,
  loadDraftFromRootFile,
  sanitizeIncomingDraft,
  seedApprovedFromDraft,
  type PendingPartFile,
} from './sessionDrafts';
import { resolveRequest, resolveText } from './variables';

export interface HttpAccess {
  readonly send: HttpSender;
  readonly copy: (text: string) => void;
  readonly chooseFile?: () => Promise<string | undefined>;
  readonly sizeOf?: (file: string) => Promise<number>;
  readonly readFile?: (file: string) => Promise<string>;
  readonly codePage?: () => Promise<TextEncoding>;
  readonly defaultOptions?: () => RequestOptions;
  readonly patterns?: PatternSearch;
  readonly post?: (page: Page, message: HttpToWebview) => void;
}

type PendingOpen = {
  readonly draft: RequestDraft;
  readonly sourceFile?: string;
};

type TabSession = {
  draft: RequestDraft;
  sourceFile: string | undefined;
  rawEditor: RawEditorState | undefined;
  inFlight: AbortController | undefined;
  finding: AbortController | undefined;
  findingRequest: number | undefined;
  choosingFile: boolean;
  settingPretty: boolean;
  wantedPretty: boolean | undefined;
  readonly approvedFiles: Set<string>;
  readonly approvedFileValues: Set<string>;
  readonly pendingPartFiles: Map<string, PendingPartFile>;
  error: string | undefined;
  response: StoredResponse | undefined;
  revisions: number;
};

export class HttpTool implements Tool {
  readonly viewVersion = viewVersion;
  private shell: ShellAccess = unattachedShell;
  private readonly shown = new Map<Page, string>();
  private readonly sessions = new Map<string, TabSession>();
  private readonly loadingSessions = new Map<
    string,
    Promise<TabSession | undefined>
  >();
  private readonly pendingOpenDrafts: PendingOpen[] = [];

  constructor(private readonly access: HttpAccess) {}

  attach(shell: ShellAccess): void {
    this.shell = shell;
  }

  ready(): void {}

  private post(page: Page, message: HttpToWebview): void {
    if (this.access.post !== undefined) {
      this.access.post(page, message);
      return;
    }
    postTool.http(page, message);
  }

  private blankDraft(): RequestDraft {
    const base = emptyRequestDraft();
    const defaults = this.access.defaultOptions?.();
    return defaults === undefined ? base : { ...base, options: defaults };
  }

  private createSession(
    tabId: string,
    draft: RequestDraft,
    sourceFile?: string,
  ): TabSession {
    const { approvedFiles, approvedFileValues } = seedApprovedFromDraft(draft);
    const created: TabSession = {
      draft,
      sourceFile,
      rawEditor: undefined,
      inFlight: undefined,
      finding: undefined,
      findingRequest: undefined,
      choosingFile: false,
      settingPretty: false,
      wantedPretty: undefined,
      approvedFiles,
      approvedFileValues,
      pendingPartFiles: new Map(),
      error: undefined,
      response: undefined,
      revisions: 0,
    };
    this.sessions.set(tabId, created);
    return created;
  }

  private ensureSession(page: Page, tab: Tab): Promise<TabSession | undefined> {
    const existing = this.sessions.get(tab.id);
    if (existing !== undefined) {
      return Promise.resolve(existing);
    }
    const inProgress = this.loadingSessions.get(tab.id);
    if (inProgress !== undefined) {
      return inProgress;
    }
    const pending = this.pendingOpenDrafts.shift();
    if (pending !== undefined) {
      return Promise.resolve(
        this.createSession(tab.id, pending.draft, pending.sourceFile),
      );
    }
    const rootFile =
      tab.root !== undefined && isHttpFile(tab.root) ? tab.root : undefined;
    if (rootFile === undefined || this.access.readFile === undefined) {
      return Promise.resolve(
        this.createSession(tab.id, this.blankDraft(), rootFile),
      );
    }
    const readFile = this.access.readFile;
    let loading: Promise<TabSession | undefined> | undefined;
    loading = (async (): Promise<TabSession | undefined> => {
      const seeded = await loadDraftFromRootFile(
        page,
        rootFile,
        this.blankDraft(),
        readFile,
        this.access.sizeOf,
        this.access.defaultOptions?.(),
        this.shell,
      );
      if (this.loadingSessions.get(tab.id) !== loading) {
        return undefined;
      }
      const latest = this.sessions.get(tab.id);
      if (latest !== undefined) {
        return latest;
      }
      const created = this.createSession(tab.id, seeded, rootFile);
      this.refreshTabNames();
      return created;
    })();
    const activeLoading = loading;
    this.loadingSessions.set(tab.id, activeLoading);
    void activeLoading.finally(() => {
      if (this.loadingSessions.get(tab.id) === activeLoading) {
        this.loadingSessions.delete(tab.id);
      }
    });
    return activeLoading;
  }

  private viewOf(tab: string, session: TabSession): HttpSessionView {
    return {
      tab,
      draft: session.draft,
      ...(session.rawEditor !== undefined && { rawEditor: session.rawEditor }),
      sending: session.inFlight !== undefined,
      ...(session.error !== undefined && { error: session.error }),
      ...(session.response !== undefined && {
        response: session.response.summary,
      }),
    };
  }

  private pagesShowing(tabId: string): Page[] {
    const pages: Page[] = [];
    for (const [page, shownTab] of this.shown) {
      if (shownTab === tabId) {
        pages.push(page);
      }
    }
    return pages;
  }

  private refreshTabNames(): void {
    for (const page of this.shell.pages()) {
      this.shell.postTabs(page);
    }
  }

  private allowsPage(
    page: Page,
    tabId: string,
    allowReleasing = false,
  ): boolean {
    if (this.shell.holds(page, tabId)) {
      return true;
    }
    if (allowReleasing && this.shell.releasing?.(page, tabId) === true) {
      return true;
    }
    return false;
  }

  private async openSeededDraft(
    page: Page,
    draft: RequestDraft,
    sourceFile?: string,
  ): Promise<void> {
    if (draftExceedsBudget(draft)) {
      this.shell.notice(page, {
        level: 'error',
        message: strings.http.errors.draftTooLarge,
      });
      return;
    }
    const entry: PendingOpen = {
      draft,
      ...(sourceFile !== undefined && { sourceFile }),
    };
    this.pendingOpenDrafts.push(entry);
    try {
      await this.shell.open(page, 'http', [sourceFile], false);
    } finally {
      const staleIndex = this.pendingOpenDrafts.indexOf(entry);
      if (staleIndex !== -1) {
        this.pendingOpenDrafts.splice(staleIndex, 1);
      }
    }
    this.refreshTabNames();
  }

  async openFromEditor(
    page: Page,
    file: string | undefined,
    text: string,
    cursorOffset: number,
  ): Promise<void> {
    const httpFile = file !== undefined && isHttpFile(file) ? file : undefined;
    const baseFolder =
      httpFile !== undefined ? path.dirname(httpFile) : undefined;
    const parsed = parseHttpAtCursor(
      text,
      cursorOffset,
      baseFolder,
      this.access.defaultOptions?.(),
    );
    if (parsed === undefined) {
      this.shell.notice(page, {
        level: 'info',
        message: strings.http.errors.noRequestAtCursor,
      });
      return;
    }
    await this.openSeededDraft(page, parsed, httpFile);
  }

  async show(page: Page, tab: Tab): Promise<void> {
    for (const [other, shownTab] of this.shown) {
      if (shownTab === tab.id && other !== page) {
        this.shown.delete(other);
        this.post(other, { type: 'hide' });
      }
    }
    this.shown.set(page, tab.id);
    const session = await this.ensureSession(page, tab);
    if (
      session === undefined ||
      this.shown.get(page) !== tab.id ||
      this.sessions.get(tab.id) !== session
    ) {
      return;
    }
    this.post(page, {
      type: 'show',
      tab: tab.id,
      session: this.viewOf(tab.id, session),
    });
  }

  shows(page: Page, tab: Tab): boolean {
    return this.shown.get(page) === tab.id;
  }

  hide(page: Page): void {
    const tabId = this.shown.get(page);
    if (tabId !== undefined) {
      const session = this.sessions.get(tabId);
      session?.finding?.abort();
      if (session !== undefined) {
        session.finding = undefined;
        session.findingRequest = undefined;
      }
      this.shown.delete(page);
      this.post(page, { type: 'hide' });
    }
  }

  async preload(page: Page, tab: Tab): Promise<void> {
    await this.ensureSession(page, tab);
  }

  closed(page: Page, tab: Tab): void {
    this.loadingSessions.delete(tab.id);
    const session = this.sessions.get(tab.id);
    if (session !== undefined) {
      session.inFlight?.abort();
      session.finding?.abort();
      this.sessions.delete(tab.id);
    }
    for (const [shownPage, shownTab] of this.shown) {
      if (shownTab === tab.id) {
        this.shown.delete(shownPage);
      }
    }
    this.post(page, { type: 'closed', tab: tab.id });
  }

  async receive(page: Page, raw: unknown): Promise<void> {
    const message = decodeHttpToHost(raw);
    if (message === undefined) {
      if (
        isRecord(raw) &&
        (raw.type === 'updateDraft' || raw.type === 'updateRawEditor') &&
        typeof raw.tab === 'string' &&
        this.allowsPage(page, raw.tab)
      ) {
        const session = this.sessions.get(raw.tab);
        if (session !== undefined) {
          this.shell.notice(page, {
            level: 'error',
            message: strings.http.errors.draftTooLarge,
          });
          if (this.shown.get(page) === raw.tab) {
            this.post(page, {
              type: 'show',
              tab: raw.tab,
              session: this.viewOf(raw.tab, session),
            });
          }
        }
      }
      return;
    }
    if (isPagedMessage(message)) {
      await this.receivePaged(page, message);
      return;
    }
    if (
      !this.allowsPage(page, message.tab, message.type === 'updateRawEditor')
    ) {
      return;
    }
    const session = this.sessions.get(message.tab);
    if (session === undefined) {
      return;
    }

    switch (message.type) {
      case 'updateDraft': {
        const previousName = tabTitleOf(session.draft, strings.http.newRequest);
        const sanitized = sanitizeIncomingDraft(
          session.draft,
          message.draft,
          session.approvedFileValues,
          session.pendingPartFiles,
        );
        session.draft = sanitized.draft;
        if (message.rawEditor !== undefined) {
          session.rawEditor = message.rawEditor;
        }
        for (const rowId of sanitized.reassertedRows) {
          const pending = session.pendingPartFiles.get(rowId);
          if (pending !== undefined) {
            for (const targetPage of this.pagesShowing(message.tab)) {
              this.post(targetPage, {
                type: 'partFileChosen',
                tab: message.tab,
                rowId,
                file: pending.file,
                fileName: pending.fileName,
              });
            }
          }
        }
        if (
          tabTitleOf(session.draft, strings.http.newRequest) !== previousName
        ) {
          this.refreshTabNames();
        }
        return;
      }
      case 'updateRawEditor': {
        const nextDraft = { ...session.draft, rawText: message.rawText };
        if (draftExceedsBudget(nextDraft)) {
          this.shell.notice(page, {
            level: 'error',
            message: strings.http.errors.draftTooLarge,
          });
          if (this.shown.get(page) === message.tab) {
            this.post(page, {
              type: 'show',
              tab: message.tab,
              session: this.viewOf(message.tab, session),
            });
          }
          return;
        }
        session.draft = nextDraft;
        if (message.rawEditor !== undefined) {
          session.rawEditor = message.rawEditor;
        }
        return;
      }
      case 'send':
        await this.executeSend(message.tab, session);
        return;
      case 'cancel':
        session.inFlight?.abort();
        return;
      case 'setPretty': {
        if (session.inFlight !== undefined) {
          return;
        }
        const initial = session.response;
        if (initial === undefined || !initial.summary.canPretty) {
          return;
        }
        session.wantedPretty = message.pretty;
        if (session.settingPretty) {
          return;
        }
        session.settingPretty = true;
        try {
          while (
            session.wantedPretty !== undefined &&
            session.inFlight === undefined &&
            session.response !== undefined &&
            session.response.summary.canPretty &&
            session.response.summary.pretty !== session.wantedPretty
          ) {
            const targetPretty = session.wantedPretty;
            const current = session.response;
            session.finding?.abort();
            session.finding = undefined;
            session.findingRequest = undefined;
            const explicitCharset = encodingFromContentType(
              current.summary.contentType,
            );
            const fallback =
              explicitCharset ?? (await this.access.codePage?.());
            if (
              this.sessions.get(message.tab) !== session ||
              session.response !== current ||
              session.inFlight !== undefined
            ) {
              return;
            }
            session.revisions += 1;
            const rebuilt = rebuildPrettyResponse(
              current,
              session.revisions,
              targetPretty,
              explicitCharset,
              fallback,
            );
            session.response = rebuilt;
            for (const targetPage of this.pagesShowing(message.tab)) {
              this.post(targetPage, {
                type: 'responded',
                tab: message.tab,
                response: rebuilt.summary,
                kind: 'pretty',
              });
            }
          }
        } finally {
          session.settingPretty = false;
          session.wantedPretty = undefined;
        }
        return;
      }
      case 'choosePartFile': {
        if (session.choosingFile) {
          return;
        }
        session.choosingFile = true;
        let chosen: string | undefined;
        try {
          chosen = await this.access.chooseFile?.();
        } finally {
          session.choosingFile = false;
        }
        if (chosen === undefined || chosen === '') {
          return;
        }
        const liveSession = this.sessions.get(message.tab);
        if (liveSession !== session) {
          return;
        }
        liveSession.approvedFiles.add(chosen);
        liveSession.approvedFileValues.add(chosen);
        const fileName = path.basename(chosen);
        liveSession.pendingPartFiles.set(message.rowId, {
          file: chosen,
          fileName,
        });
        liveSession.draft = {
          ...liveSession.draft,
          body: {
            ...liveSession.draft.body,
            multipart: liveSession.draft.body.multipart.map((row) => {
              if (row.id !== message.rowId) {
                return row;
              }
              return {
                ...withoutFile(row),
                kind: 'file',
                value: chosen,
                fileName,
              };
            }),
          },
        };
        for (const targetPage of this.pagesShowing(message.tab)) {
          this.post(targetPage, {
            type: 'partFileChosen',
            tab: message.tab,
            rowId: message.rowId,
            file: chosen,
            fileName,
          });
        }
        return;
      }
    }
  }

  private async receivePaged(page: Page, message: PagedToHost): Promise<void> {
    const tabId = message.tab;
    if (!this.allowsPage(page, tabId, message.type === 'stopFind')) {
      return;
    }
    const session = this.sessions.get(tabId);
    if (session === undefined) {
      return;
    }
    await handlePagedResponseMessage(
      page,
      message,
      session,
      this.access.patterns,
      this.access.copy,
      this.shell,
      () =>
        this.shown.get(page) === tabId && this.sessions.get(tabId) === session,
      (reply) => this.post(page, reply),
    );
  }

  private async executeSend(tabId: string, session: TabSession): Promise<void> {
    if (session.draft.url.trim() === '') {
      session.inFlight?.abort();
      session.inFlight = undefined;
      session.finding?.abort();
      session.finding = undefined;
      session.findingRequest = undefined;
      session.response = undefined;
      session.error = strings.http.errors.emptyUrl;
      for (const page of this.pagesShowing(tabId)) {
        this.post(page, {
          type: 'sending',
          tab: tabId,
          sending: false,
          error: session.error,
        });
      }
      return;
    }

    session.inFlight?.abort();
    session.finding?.abort();
    session.finding = undefined;
    session.findingRequest = undefined;

    const controller = new AbortController();
    session.inFlight = controller;
    session.error = undefined;

    for (const page of this.pagesShowing(tabId)) {
      this.post(page, { type: 'sending', tab: tabId, sending: true });
    }

    const draftSnapshot = session.draft;
    const approvedSnapshot = new Set(session.approvedFiles);
    const timeoutMs = draftSnapshot.options.timeoutMs;
    try {
      const resolved = resolveRequest(draftSnapshot, {}, approvedSnapshot);
      const sent = await this.access.send({
        request: resolved,
        signal: controller.signal,
        interpolateFile: (fileText) =>
          resolveText(fileText, draftSnapshot.variables),
        uploadPolicy: {
          approvedFiles: approvedSnapshot,
          ...(draftSnapshot.baseFolder !== undefined && {
            baseFolder: draftSnapshot.baseFolder,
          }),
        },
      });
      if (
        this.sessions.get(tabId) !== session ||
        session.inFlight !== controller
      ) {
        return;
      }
      if (controller.signal.aborted) {
        throw new SendFailure('cancelled', 'cancelled');
      }

      const contentType =
        sent.headers.find((h) => h.name.toLowerCase() === 'content-type')
          ?.value ?? '';
      const explicitCharset = encodingFromContentType(contentType);
      const prettyBytes = formatPrettyBytes(
        sent.body,
        contentType,
        explicitCharset,
      );
      const fallback = explicitCharset ?? (await this.access.codePage?.());
      if (
        this.sessions.get(tabId) !== session ||
        session.inFlight !== controller
      ) {
        return;
      }
      if (controller.signal.aborted) {
        throw new SendFailure('cancelled', 'cancelled');
      }
      session.inFlight = undefined;
      session.revisions += 1;
      const stored = buildStoredResponse(
        session.revisions,
        sent,
        contentType,
        explicitCharset,
        prettyBytes,
        fallback,
      );
      session.response = stored;

      for (const page of this.pagesShowing(tabId)) {
        this.post(page, {
          type: 'sending',
          tab: tabId,
          sending: false,
        });
        this.post(page, {
          type: 'responded',
          tab: tabId,
          response: stored.summary,
          kind: 'response',
        });
      }
    } catch (err) {
      if (
        this.sessions.get(tabId) !== session ||
        session.inFlight !== controller
      ) {
        return;
      }
      session.inFlight = undefined;
      session.response = undefined;
      const message = formatSendFailure(err, timeoutMs);
      session.error = message;
      for (const page of this.pagesShowing(tabId)) {
        this.post(page, {
          type: 'sending',
          tab: tabId,
          sending: false,
          error: message,
        });
      }
    }
  }

  responsePreview(url: URL): Promise<Response> {
    return Promise.resolve(
      serveStoredPreview(
        url,
        this.shell.tabs(),
        (tabId) => this.sessions.get(tabId)?.response,
      ),
    );
  }

  refreshShown(): Promise<void> {
    return Promise.resolve();
  }

  names(tabs: readonly Tab[]): ReadonlyMap<string, TabName> {
    return new Map(
      tabs.map((tab) => {
        const session = this.sessions.get(tab.id);
        const name =
          session === undefined
            ? strings.http.newRequest
            : tabTitleOf(session.draft, strings.http.newRequest);
        return [tab.id, { name }];
      }),
    );
  }

  pathOf(tab: Tab): string | undefined {
    const session = this.sessions.get(tab.id);
    return session?.sourceFile ?? tab.root ?? session?.draft.baseFolder;
  }

  visited(): void {}

  async open(page: Page, paths?: readonly string[]): Promise<void> {
    const candidate = paths?.find((item) => item !== '' && isHttpFile(item));
    await this.shell.open(page, 'http', [candidate], false);
  }

  async newTab(page: Page): Promise<void> {
    await this.shell.open(page, 'http', [undefined], false);
  }

  reloadSettings(): void {}

  quit(): void {
    for (const session of this.sessions.values()) {
      session.inFlight?.abort();
      session.finding?.abort();
    }
    this.sessions.clear();
    this.loadingSessions.clear();
    this.shown.clear();
    this.pendingOpenDrafts.length = 0;
  }
}
