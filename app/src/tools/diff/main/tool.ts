import {
  diffToHostDecoder,
  viewVersion,
  type ComparedSide,
} from '../shared/protocol';
import { strings } from '../../../lib/shared/strings';
import type { Sentence } from '../../../lib/shared/sentences';
import type { DiffSettings } from '../../../components/diff/shared/settings';
import type { Log } from '../../../lib/main/log';
import type { UserSettings } from '../../../shell/main/userSettings';
import {
  postTool,
  unattachedShell,
  type Page,
  type ShellAccess,
  type Tab,
  type TabName,
  type Tool,
} from '../../../shell/main/toolContract';
import { comparedNames, type GitRun } from './compare';
import type { CopyOf } from './readableSides';
import { DecodedCopies, decodedSides } from './decodedSides';
import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import { withChosen } from './versionChoice';
import type { FileHistoryListed } from '../../../components/versions/shared/versions';
import type { Compared } from '../../../shell/main/savedTabs';
import { ComparedImages } from './comparedImages';
import { Comparisons } from './comparisons';

export interface DiffAccess {
  readonly log: Log;
  readonly userSettings: UserSettings;
  readonly run: GitRun;
  readonly missingGit: () => Promise<Sentence | undefined>;
  readonly versionCopy: CopyOf;
  readonly fileHistory: (
    file: string,
  ) => Promise<FileHistoryListed | undefined>;
  readonly decodedCopies: string;
  readonly codePage: () => Promise<TextEncoding>;
  readonly closed?: (file: string) => void;
}

function comparedTabName(compared: Compared): TabName {
  const [oldName, newName] = comparedNames(compared);
  return {
    name:
      oldName === newName
        ? newName
        : strings.messages.compareTab(oldName, newName),
  };
}

export class DiffTool implements Tool {
  readonly viewVersion = viewVersion;
  private shell: ShellAccess = unattachedShell;
  private readonly comparisons: Comparisons;
  private readonly copies: DecodedCopies;
  private readonly images: ComparedImages;
  private readonly showing = new Map<
    Page,
    { readonly tab: string; readonly token: number }
  >();
  private nextToken = 0;
  private lastSettings: DiffSettings;
  private readonly stopListening: () => void;

  constructor(private readonly access: DiffAccess) {
    this.lastSettings = this.settings;
    this.copies = new DecodedCopies(access.decodedCopies);
    this.comparisons = new Comparisons(
      access.log,
      access.run,
      () => this.settings,
      () => this.shell,
      (file, rev) => access.versionCopy(file, rev),
      (file) => access.fileHistory(file),
      (read) => decodedSides(read, access.decodedCopies, access.codePage),
      {
        onDecoded: (tab, readable, decoded, mode) => {
          if (mode === 'discard') {
            this.copies.discard(readable, decoded);
          } else {
            this.copies.track(tab, readable, decoded, mode === 'replace');
          }
        },
      },
    );
    this.images = new ComparedImages(
      access.log,
      (tab) => this.comparisons.of(tab)?.compared,
      (compared) => this.comparisons.readable(compared),
    );
    this.stopListening = access.userSettings.listen(() =>
      this.syncFromSettings(),
    );
  }

  private get settings(): DiffSettings {
    const { diffLayout, ignoreWhitespace, showEntireFile } =
      this.access.userSettings.settings.tools.diff;
    return { diffLayout, ignoreWhitespace, showEntireFile };
  }

  attach(shell: ShellAccess): void {
    this.shell = shell;
  }

  ready(): void {}

  async show(page: Page, tab: Tab): Promise<void> {
    for (const [other, active] of this.showing) {
      if (active.tab === tab.id && other !== page) {
        this.showing.delete(other);
        this.comparisons.stop(other);
        postTool.diff(other, { type: 'hide' });
      }
    }
    for (const [other, comparing] of this.comparisons.shown) {
      if (comparing.tab === tab.id && other !== page) {
        this.comparisons.stop(other);
        postTool.diff(other, { type: 'hide' });
      }
    }
    if (tab.compare === undefined) {
      this.hide(page);
      return;
    }
    if (this.comparisons.shown.get(page)?.tab !== tab.id) {
      this.comparisons.stop(page);
    }
    this.copies.open(tab.id);
    const token = ++this.nextToken;
    this.showing.set(page, { tab: tab.id, token });
    postTool.diff(page, { type: 'show', tab: tab.id, settings: this.settings });
    const missing = await this.access.missingGit();
    if (this.showing.get(page)?.token !== token) {
      return;
    }
    if (missing !== undefined) {
      this.shell.notice(page, { level: 'error', message: missing });
    }
    await this.comparisons.show(page, tab.id, tab.compare);
  }

  shows(page: Page, tab: Tab): boolean {
    return (
      this.showing.get(page)?.tab === tab.id ||
      this.comparisons.shown.get(page)?.tab === tab.id
    );
  }

  hide(page: Page): void {
    const hadShowing = this.showing.delete(page);
    const hadComparison = this.comparisons.shown.has(page);
    if (hadComparison) {
      this.comparisons.stop(page);
    }
    if (hadShowing || hadComparison) {
      postTool.diff(page, { type: 'hide' });
    }
  }

  preload(): Promise<void> {
    return Promise.resolve();
  }

  closed(page: Page, tab: Tab): void {
    postTool.diff(page, { type: 'closed', tab: tab.id });
    this.copies.release(tab.id);
    if (tab.compare !== undefined) {
      this.access.closed?.(tab.compare.old);
      this.access.closed?.(tab.compare.new);
    }
    for (const [shownIn, active] of this.showing) {
      if (active.tab === tab.id) {
        this.showing.delete(shownIn);
      }
    }
    for (const [shownIn, comparing] of this.comparisons.shown) {
      if (comparing.tab === tab.id) {
        this.comparisons.stop(shownIn);
      }
    }
  }

  async receive(page: Page, raw: unknown): Promise<void> {
    const message = diffToHostDecoder.decode(raw);
    if (message === undefined) {
      return;
    }
    if (!this.showing.has(page) && !this.comparisons.shown.has(page)) {
      return;
    }
    const { userSettings } = this.access;
    switch (message.type) {
      case 'loadTexts':
        await this.comparisons.sendTexts(page, message.tab, message.requests);
        return;
      case 'refresh':
        await this.comparisons.refresh(page, message.tab);
        return;
      case 'setShowEntireFile':
        this.lastSettings = { ...this.settings, showEntireFile: message.show };
        this.save(userSettings.setIn('diff', 'showEntireFile', message.show));
        await this.broadcastSettings(true);
        return;
      case 'setIgnoreWhitespace':
        this.lastSettings = {
          ...this.settings,
          ignoreWhitespace: message.ignore,
        };
        this.save(
          userSettings.setIn('diff', 'ignoreWhitespace', message.ignore),
        );
        await this.broadcastSettings(true);
        return;
      case 'setDiffLayout':
        this.lastSettings = { ...this.settings, diffLayout: message.layout };
        this.save(userSettings.setIn('diff', 'diffLayout', message.layout));
        await this.broadcastSettings(false);
        return;
      case 'chooseVersion':
        await this.chooseVersion(page, message.tab, message.side, message.rev);
        return;
      default:
        message satisfies never;
    }
  }

  private syncFromSettings(): void {
    const next = this.settings;
    const prev = this.lastSettings;
    const diffChanged =
      next.showEntireFile !== prev.showEntireFile ||
      next.ignoreWhitespace !== prev.ignoreWhitespace;
    if (!diffChanged && next.diffLayout === prev.diffLayout) {
      return;
    }
    this.lastSettings = next;
    void this.shell.track(
      this.broadcastSettings(diffChanged).catch(() => undefined),
    );
  }

  private async broadcastSettings(refresh: boolean): Promise<void> {
    const settings = this.settings;
    for (const open of this.shell.pages()) {
      postTool.diff(open, { type: 'settings', settings });
    }
    if (refresh) {
      await Promise.all(
        [...this.comparisons.shown.keys()].map((shownPage) =>
          this.comparisons.send(shownPage),
        ),
      );
    }
  }

  private async chooseVersion(
    page: Page,
    tab: string,
    side: ComparedSide,
    rev: string | undefined,
  ): Promise<void> {
    const comparing = this.comparisons.shown.get(page);
    if (comparing === undefined || comparing.tab !== tab) {
      return;
    }
    const next = withChosen(comparing.compared, side, rev, comparing.listed);
    if (next === undefined) {
      return;
    }
    this.shell.setCompare(comparing.tab, next);
    await this.comparisons.show(page, comparing.tab, next);
  }

  refreshShown(page: Page): Promise<void> {
    return this.comparisons.send(page);
  }

  names(tabs: readonly Tab[]): ReadonlyMap<string, TabName> {
    return new Map(
      tabs.flatMap((tab): [string, TabName][] =>
        tab.compare === undefined
          ? []
          : [[tab.id, comparedTabName(tab.compare)]],
      ),
    );
  }

  pathOf(tab: Tab): string | undefined {
    return tab.compare?.new;
  }

  visited(): void {}

  open(page: Page, roots: readonly string[]): Promise<void> {
    const [file] = roots;
    return file === undefined
      ? Promise.resolve()
      : this.openHistory(page, file);
  }

  async openHistory(page: Page, file: string, rev?: string): Promise<void> {
    const listed = await this.comparisons.listed(file);
    const compared =
      listed &&
      withChosen({ old: file, new: file }, 'new', rev, { new: listed });
    if (compared?.oldVersion === undefined) {
      this.shell.notice(page, {
        level: 'info',
        message: strings.diff.noEarlierVersion(file),
      });
      return;
    }
    await this.shell.openCompare(page, compared);
  }

  newTab(): Promise<void> {
    return Promise.resolve();
  }

  reloadSettings(): void {
    this.lastSettings = this.settings;
    void this.broadcastSettings(true);
  }

  quit(): void {
    this.stopListening();
    this.showing.clear();
    for (const page of this.comparisons.shown.keys()) {
      this.comparisons.stop(page);
    }
    this.copies.clear();
  }

  image(url: URL): Promise<Response> {
    return this.shell.track(this.images.image(url));
  }

  private save(saving: Promise<void>): void {
    void saving.catch((error: unknown) => {
      this.access.log.error(strings.log.savingFailed);
      this.access.log.error(error);
    });
  }
}
