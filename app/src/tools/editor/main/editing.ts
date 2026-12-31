import type { Page } from '../../../shell/main/toolContract';
import { strings } from '../../../lib/shared/strings';
import type { Sentence } from '../../../lib/shared/sentences';
import type { EndingSource } from '../shared/protocol';
import {
  isTextEncoding,
  type TextEncoding,
} from '../../../components/encodings/shared/textEncodings';
import type { EditedText } from './editedText';
import type {
  EditingAccess,
  EditingMessage,
  EditingShell,
  Overwriting,
  ViewedStart,
} from './editingAccess';
import {
  hasRecoveredCopy,
  isGone,
  keepCopy,
  keepEditState,
  keepOrDrop,
  markBack,
  markGone,
  markOther,
  markReloaded,
  openedFromRead,
  recoveryKey,
  type Opened,
} from './editedRecovery';
import { NotPutBack, ReadOnlyFile } from '../../../lib/main/fileSaving';
import {
  applySaveIn,
  editingMessageOf,
  hasSource,
  loadEditedFile,
  refusalOf,
  savedReadOf,
  savedStampOf,
  saveErrorMessage,
  savingRulesFor,
  takeSettingsRules,
  shownOf,
  unencodableMessage,
  viewedStartOf,
} from './editingLoad';
import { inTurnOf } from './editingTurns';
import {
  askInTab,
  postEditedText,
  postTextSaved,
  tellOpened,
  tellOutside,
} from './editingNotices';

export type { EditingMessage };

export class Editing {
  private readonly opened = new Map<string, Opened>();
  private readonly generations = new Map<string, number>();
  private readonly saves = new Map<string, Promise<unknown>>();
  private readonly opening = new Map<
    string,
    { readonly file: string; readonly loading: Promise<Opened> }
  >();
  private readonly starts = new Map<string, ViewedStart>();

  constructor(
    private readonly access: EditingAccess,
    private readonly shell: EditingShell,
  ) {}

  refusal(file: string, named = file): Promise<Sentence | undefined> {
    return refusalOf(this.access, file, named);
  }

  startAt(file: string, start: ViewedStart): void {
    this.starts.set(file, start);
  }

  async show(page: Page, tab: string, file: string): Promise<void> {
    const known = this.opened.get(tab);
    const opened = await this.open(tab, file);
    if (this.opened.get(tab) !== opened) {
      return;
    }
    if (opened !== known && opened.read.made && this.shell.holds(page, tab)) {
      this.shell.namesChanged(page);
    }
    if (!this.shell.shows(page, tab)) {
      if (opened.droppedRecovery === true && this.shell.holds(page, tab)) {
        opened.droppedRecovery = false;
        this.shell.namesChanged(page);
      }
      void this.findSources(tab, opened);
      return;
    }
    this.postEditing(page, tab, opened);
    tellOpened(this.shell, page, opened);
    void this.findSources(tab, opened);
  }

  private async findSources(tab: string, opened: Opened): Promise<void> {
    const { endingSources } = this.access;
    if (endingSources === undefined) {
      return;
    }
    let endings: readonly EndingSource[];
    try {
      endings = await endingSources(opened.file);
    } catch {
      return;
    }
    if (this.opened.get(tab) !== opened) {
      return;
    }
    opened.endings = endings;
    for (const page of this.shell.pagesShowing(tab)) {
      this.postEditing(page, tab, opened);
    }
  }

  private watchFile(tab: string, opened: Opened): () => void {
    return this.access.watch(opened.file, () => {
      void this.inTurn(tab, () => this.changedOnDisk(tab, opened));
    });
  }

  private tellNames(tab: string): void {
    for (const page of this.shell.pagesHolding(tab)) {
      this.shell.namesChanged(page);
    }
  }

  private postEditing(page: Page, tab: string, opened: Opened): void {
    this.shell.post(
      page,
      editingMessageOf(tab, opened.file, opened.read, opened),
    );
  }

  private hasRecovered(tab: string, file: string): boolean {
    return hasRecoveredCopy(this.access.recovery, tab, file);
  }

  private nextGeneration(tab: string): number {
    const next = (this.generations.get(tab) ?? -1) + 1;
    this.generations.set(tab, next);
    return next;
  }

  private async open(tab: string, file: string): Promise<Opened> {
    const known = this.opened.get(tab);
    if (
      known !== undefined &&
      known.file === file &&
      known.read.text !== undefined
    ) {
      return known;
    }
    const pending = this.opening.get(tab);
    if (pending?.file === file) {
      return pending.loading;
    }
    const start = this.starts.get(file);
    this.starts.delete(file);
    const loading = loadEditedFile(
      this.access,
      file,
      0,
      start?.encoding,
      start?.byte,
    ).then((read): Opened => {
      const active = this.opening.get(tab)?.loading === loading;
      const current = this.opened.get(tab);
      if (
        active &&
        current !== undefined &&
        current.file === file &&
        current.read.text !== undefined
      ) {
        return current;
      }
      const opened = openedFromRead({
        recovery: this.access.recovery,
        tab,
        file,
        read,
        readOnly: this.access.readOnly(file),
        chosen: start?.encoding,
        active,
        nextGeneration: () => this.nextGeneration(tab),
      });
      if (active) {
        this.opened.get(tab)?.stop();
        opened.stop = this.watchFile(tab, opened);
        this.opened.set(tab, opened);
        if (opened.changed && opened.read.text !== undefined) {
          keepCopy(
            this.access.recovery,
            tab,
            opened.file,
            opened.read.text,
            opened.read.stamp,
          );
        }
      }
      return opened;
    });
    this.opening.set(tab, { file, loading });
    try {
      return await loading;
    } finally {
      if (this.opening.get(tab)?.loading === loading) {
        this.opening.delete(tab);
      }
    }
  }

  private async changedOnDisk(tab: string, opened: Opened): Promise<void> {
    if (opened.saving) {
      return;
    }
    const stamp = await this.access.stampOf(opened.file);
    if (this.opened.get(tab) !== opened || opened.saving) {
      return;
    }
    if (opened.savingOver !== undefined && opened.savingOver.stamp !== stamp) {
      opened.savingOver = undefined;
    }
    if (stamp === opened.read.stamp) {
      return;
    }
    if (opened.gone !== undefined && opened.gone.stamp === stamp) {
      markBack(opened, opened.gone);
      this.diskStateTold(tab, opened);
      return;
    }
    if (!opened.changed) {
      if (
        opened.read.text === undefined &&
        this.hasRecovered(tab, opened.file)
      ) {
        await this.recoverReadable(tab, opened);
        return;
      }
      await this.readAgain(tab, opened, opened.chosen ?? 'auto', true);
      return;
    }
    if (
      stamp === undefined &&
      opened.read.text !== undefined &&
      !opened.read.made &&
      opened.gone === undefined
    ) {
      this.gone(tab, opened, true);
      return;
    }
    this.changedOutside(tab, opened);
  }

  private async recoverReadable(tab: string, previous: Opened): Promise<void> {
    const opened = await this.open(tab, previous.file);
    if (this.opened.get(tab) !== opened || opened.read.text === undefined) {
      return;
    }
    const pages = this.shell.pagesShowing(tab);
    for (const page of pages) {
      this.postEditing(page, tab, opened);
      tellOpened(this.shell, page, opened);
    }
    if (pages.length > 0) {
      void this.findSources(tab, opened);
    }
  }

  private gone(tab: string, opened: Opened, outside = false): void {
    if (opened.gone === undefined) {
      markGone(opened, outside);
      this.diskStateTold(tab, opened);
      tellOutside(this.shell, tab, opened);
    }
  }

  private diskStateTold(tab: string, opened: Opened): void {
    keepOrDrop(this.access.recovery, tab, opened);
    for (const page of this.shell.pagesShowing(tab)) {
      this.postEditing(page, tab, opened);
    }
    this.tellNames(tab);
  }

  private changedOutside(tab: string, opened: Opened): void {
    if (markOther(opened)) {
      this.diskStateTold(tab, opened);
    }
    if (!opened.outside) {
      opened.outside = true;
      tellOutside(this.shell, tab, opened);
    }
  }

  private async readAgain(
    tab: string,
    opened: Opened,
    choice: TextEncoding | 'auto' = opened.chosen ?? 'auto',
    keepsEdits = false,
    origin?: Page,
    askOnEdit = false,
  ): Promise<void> {
    const chosen = choice === 'auto' ? undefined : choice;
    const read = await loadEditedFile(this.access, opened.file, 0, chosen);
    if (this.opened.get(tab) !== opened) {
      return;
    }
    if (keepsEdits && opened.changed) {
      if (isGone(opened, read)) {
        this.gone(tab, opened, true);
      } else {
        this.changedOutside(tab, opened);
      }
      return;
    }
    if (askOnEdit && opened.changed) {
      if (origin !== undefined) {
        askInTab(this.shell, origin, tab, opened.file, {
          type: 'askReopen',
          tab,
          encoding: choice,
        });
      }
      return;
    }
    if (isGone(opened, read)) {
      this.gone(tab, opened);
      return;
    }
    if (read.text !== undefined) {
      read.text.version = (opened.read.text?.version ?? 0) + 1;
      read.text.generation = this.nextGeneration(tab);
    }
    const wasUnsaved = this.unsaved(tab, opened.file);
    const wasChanged = opened.changed;
    markReloaded(opened, read, chosen);
    this.access.recovery?.drop(recoveryKey(tab));
    const showing = this.shell.pagesShowing(tab);
    for (const page of showing) {
      if (wasChanged) {
        this.shell.post(page, { type: 'textChanged', tab, changed: false });
      }
      this.postEditing(page, tab, opened);
      if (read.text !== undefined) {
        this.shell.post(page, {
          type: 'editedText',
          tab,
          shown: shownOf(read, read.text),
          reloaded: true,
        });
      }
    }
    if (this.unsaved(tab, opened.file) !== wasUnsaved) {
      this.tellNames(tab);
    }
  }

  async refresh(tab: string): Promise<void> {
    const opened = this.opened.get(tab);
    if (opened === undefined || opened.read.text !== undefined) {
      return;
    }
    await this.inTurn(tab, async () => {
      if (this.opened.get(tab) !== opened || opened.read.text !== undefined) {
        return;
      }
      if (this.hasRecovered(tab, opened.file)) {
        await this.recoverReadable(tab, opened);
        return;
      }
      await this.readAgain(tab, opened, opened.chosen ?? 'auto', true);
      if (this.opened.get(tab) === opened && opened.read.text !== undefined) {
        void this.findSources(tab, opened);
      }
    });
  }

  async receive(page: Page, message: EditingMessage): Promise<void> {
    const opened = this.opened.get(message.tab);
    const allowed =
      this.shell.holds(page, message.tab) ||
      (message.type === 'editState' &&
        this.shell.releasing?.(page, message.tab) === true);
    if (opened === undefined || !allowed) {
      return;
    }
    if (message.type === 'reloadEdited') {
      await this.inTurn(message.tab, async () => {
        if (this.opened.get(message.tab) !== opened) {
          return;
        }
        if (
          opened.read.text === undefined &&
          this.hasRecovered(message.tab, opened.file)
        ) {
          await this.recoverReadable(message.tab, opened);
          return;
        }
        await this.readAgain(
          message.tab,
          opened,
          opened.chosen ?? 'auto',
          false,
          page,
        );
        if (
          this.opened.get(message.tab) === opened &&
          opened.read.text !== undefined &&
          opened.endings === undefined
        ) {
          void this.findSources(message.tab, opened);
        }
      });
      return;
    }
    const text = opened.read.text;
    if (text === undefined) {
      return;
    }
    switch (message.type) {
      case 'readEdited':
        postEditedText(this.shell, page, message.tab, opened, text);
        return;
      case 'editText':
        this.edit(page, message.tab, opened, text, message.update);
        return;
      case 'editState':
        keepEditState(opened, text, message);
        return;
      case 'saveText':
        await this.save(page, message.tab, {
          readOnly: message.overwriteReadOnly === true,
          changed: message.overwriteChanged === true,
        });
        return;
      case 'saveIn':
        await this.inTurn(message.tab, () => {
          if (
            this.opened.get(message.tab) === opened &&
            opened.read.text === text
          ) {
            this.saveIn(page, message.tab, opened, text, message);
          }
          return Promise.resolve();
        });
        return;
      case 'reopenIn':
        if (message.encoding === 'auto' || isTextEncoding(message.encoding)) {
          const { encoding } = message;
          const discard = message.discard === true;
          await this.inTurn(message.tab, () => {
            if (this.opened.get(message.tab) !== opened) {
              return Promise.resolve();
            }
            if (!discard && opened.changed) {
              askInTab(this.shell, page, message.tab, opened.file, {
                type: 'askReopen',
                tab: message.tab,
                encoding,
              });
              return Promise.resolve();
            }
            return this.readAgain(
              message.tab,
              opened,
              encoding,
              false,
              page,
              !discard,
            );
          });
        }
        return;
      case 'editSource':
        if (
          hasSource(
            opened.endings,
            opened.read.encodings,
            opened.read.rules,
            message.file,
          )
        ) {
          await this.shell.openEdit(page, message.file);
        }
        return;
      default:
        message satisfies never;
    }
  }

  private saveIn(
    page: Page,
    tab: string,
    opened: Opened,
    text: EditedText,
    { encoding, bom }: { readonly encoding: unknown; readonly bom: unknown },
  ): void {
    if (opened.readOnly) {
      return;
    }
    const result = applySaveIn(opened.file, text, encoding, bom);
    if (result.kind === 'invalid') {
      return;
    }
    if (result.kind === 'refused') {
      this.shell.notice(page, { level: 'error', message: result.message });
      return;
    }
    for (const shownIn of this.shell.pagesShowing(tab)) {
      this.postEditing(shownIn, tab, opened);
    }
    this.changedTo(tab, opened, text.changed());
  }

  private edit(
    page: Page,
    tab: string,
    opened: Opened,
    text: EditedText,
    update: unknown,
  ): void {
    if (opened.readOnly || !text.edit(update)) {
      opened.kept = undefined;
      postEditedText(this.shell, page, tab, opened, text);
      return;
    }
    this.changedTo(tab, opened, text.changed());
  }

  private changedTo(tab: string, opened: Opened, changed: boolean): void {
    const wasChanged = opened.changed;
    opened.changed = changed;
    keepOrDrop(this.access.recovery, tab, opened);
    if (wasChanged === changed) {
      return;
    }
    for (const shownIn of this.shell.pagesShowing(tab)) {
      this.shell.post(shownIn, { type: 'textChanged', tab, changed });
    }
    this.tellNames(tab);
  }

  save(
    page: Page,
    tab: string,
    overwriting: Overwriting = {},
    file?: string,
  ): Promise<boolean> {
    return this.inTurn(tab, () => this.savedNow(page, tab, overwriting, file));
  }

  private inTurn<T>(tab: string, work: () => Promise<T>): Promise<T> {
    return inTurnOf(this.saves, tab, work);
  }

  private async savedNow(
    page: Page,
    tab: string,
    overwriting: Overwriting,
    fileToLoad?: string,
  ): Promise<boolean> {
    let opened = this.opened.get(tab);
    if (
      (opened === undefined || opened.read.text === undefined) &&
      fileToLoad !== undefined &&
      this.hasRecovered(tab, fileToLoad)
    ) {
      opened = await this.open(tab, fileToLoad);
      if (this.opened.get(tab) !== opened) {
        return false;
      }
      if (opened.read.text !== undefined && !opened.changed) {
        if (opened.droppedRecovery === true) {
          opened.droppedRecovery = false;
          this.tellNames(tab);
        }
        return true;
      }
    }
    const text = opened?.read.text;
    if (opened === undefined || text === undefined) {
      if (opened?.read.error !== undefined) {
        this.shell.notice(page, { level: 'error', message: opened.read.error });
      }
      return false;
    }
    const { file } = opened;
    if (opened.readOnly) {
      this.shell.notice(page, {
        level: 'error',
        message: strings.editor.readOnly(file),
      });
      return false;
    }
    const onDisk = await this.access.stampOf(file);
    if (this.opened.get(tab) !== opened) {
      return false;
    }
    if (overwriting.changed === true) {
      opened.savingOver = { stamp: onDisk };
    } else if (overwriting.readOnly !== true) {
      opened.savingOver = undefined;
    }
    if (
      (opened.savingOver === undefined || opened.savingOver.stamp !== onDisk) &&
      (opened.outside || onDisk !== opened.read.stamp)
    ) {
      opened.savingOver = undefined;
      askInTab(this.shell, page, tab, file, { type: 'askChangedOnDisk', tab });
      return false;
    }
    const prepared = text.prepareSave(savingRulesFor(opened.read.rules));
    if (!('bytes' in prepared.encoded)) {
      opened.savingOver = undefined;
      const { unencodable } = prepared.encoded;
      this.shell.notice(page, {
        level: 'error',
        message: unencodableMessage(file, prepared.encoding, unencodable),
      });
      return false;
    }
    const { bytes } = prepared.encoded;
    const wasMade = opened.read.made;
    opened.saving = true;
    try {
      await this.access.saveFile(file, bytes, overwriting.readOnly === true);
    } catch (error) {
      if (this.opened.get(tab) !== opened) {
        opened.saving = false;
        return false;
      }
      if (error instanceof ReadOnlyFile) {
        opened.saving = false;
        askInTab(this.shell, page, tab, file, { type: 'askOverwrite', tab });
      } else if (error instanceof NotPutBack) {
        opened.savingOver = undefined;
        let stamp: string | undefined;
        try {
          stamp = await savedStampOf(this.access, file, bytes);
        } finally {
          opened.saving = false;
        }
        if (this.opened.get(tab) !== opened) {
          return false;
        }
        opened.read = { ...opened.read, size: bytes.length, stamp };
      } else {
        opened.savingOver = undefined;
        opened.saving = false;
        this.shell.notice(page, {
          level: 'error',
          message: saveErrorMessage(file, error),
        });
      }
      return false;
    }
    if (this.opened.get(tab) !== opened) {
      opened.saving = false;
      return false;
    }
    opened.savingOver = undefined;
    try {
      const updated = await savedReadOf(
        this.access,
        file,
        opened.read,
        bytes,
        prepared.encoding,
        opened.chosen,
      );
      if (this.opened.get(tab) !== opened) {
        return false;
      }
      opened.chosen = updated.chosen;
      opened.read = updated.read;
      opened.gone = undefined;
    } finally {
      opened.saving = false;
    }
    const fromGeneration = text.generation;
    const committed = text.commitSave(prepared);
    if (committed.appliedFixes) {
      text.generation = this.nextGeneration(tab);
      opened.kept = undefined;
    }
    opened.outside = false;
    const wasChanged = opened.changed;
    this.changedTo(tab, opened, text.changed());
    if (wasMade && !opened.read.made) {
      opened.stop();
      opened.stop = this.watchFile(tab, opened);
      if (wasChanged === opened.changed) {
        this.tellNames(tab);
      }
    }
    for (const shownIn of this.shell.pagesShowing(tab)) {
      postTextSaved(this.shell, shownIn, tab, text, committed, fromGeneration);
      this.postEditing(shownIn, tab, opened);
    }
    await this.changedOnDisk(tab, opened);
    return true;
  }

  unsaved(tab: string, file?: string): boolean {
    const opened = this.opened.get(tab);
    return (
      opened?.changed === true ||
      (opened?.read.text !== undefined &&
        opened.read.made &&
        !opened.readOnly) ||
      (file !== undefined && this.hasRecovered(tab, file))
    );
  }

  viewedStart(
    tab: string,
    at: number,
  ):
    | { readonly start: ViewedStart }
    | { readonly refusal: Sentence }
    | undefined {
    const opened = this.opened.get(tab);
    return opened && viewedStartOf(opened.file, opened.read, at);
  }

  async settingsChanged(): Promise<void> {
    await Promise.all(
      [...this.opened.keys()].map((tab) =>
        this.inTurn(tab, async () => {
          const opened = this.opened.get(tab);
          if (opened === undefined) {
            return;
          }
          const updated = await takeSettingsRules(this.access, opened);
          if (updated && this.opened.get(tab) === opened) {
            for (const shownIn of this.shell.pagesShowing(tab)) {
              this.postEditing(shownIn, tab, opened);
            }
          }
        }),
      ),
    );
  }

  editedContent(
    tab: string,
  ): { readonly file: string; readonly text: string } | undefined {
    const opened = this.opened.get(tab);
    const text = opened?.read.text;
    if (opened === undefined || text === undefined) {
      return undefined;
    }
    return { file: opened.file, text: text.shown().text };
  }

  discardUnsaved(tabs: readonly string[] = []): void {
    for (const tab of new Set([
      ...this.opened.keys(),
      ...this.opening.keys(),
      ...tabs,
    ])) {
      this.closed(tab);
    }
  }

  closed(tab: string): void {
    this.access.recovery?.drop(recoveryKey(tab));
    this.opened.get(tab)?.stop();
    this.opened.delete(tab);
    this.opening.delete(tab);
    this.generations.delete(tab);
  }

  quit(): void {
    for (const opened of this.opened.values()) {
      opened.stop();
    }
    this.opened.clear();
    this.opening.clear();
    this.generations.clear();
    this.starts.clear();
  }
}
