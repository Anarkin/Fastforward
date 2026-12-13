import { basename } from 'node:path';
import type { Page } from '../../../shell/main/toolContract';
import { strings } from '../../../lib/shared/strings';
import type { Sentence } from '../../../lib/shared/sentences';
import {
  maxKeptState,
  type EditorToWebview,
  type EndingSource,
} from '../shared/protocol';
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
  keepCopy,
  openedFromRead,
  recoveryKey,
  type Opened,
} from './editedRecovery';
import { NotPutBack, ReadOnlyFile } from '../../../lib/main/fileSaving';
import { bytesVersion } from '../../../lib/main/fileVersions';
import {
  applySaveIn,
  editingMessageOf,
  hasSource,
  loadEditedFile,
  refusalOf,
  savedReadOf,
  saveErrorMessage,
  savingRulesFor,
  shownOf,
  unencodableMessage,
} from './editingLoad';
import { inTurnOf } from './editingTurns';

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
    this.tellOpened(page, opened);
    void this.findSources(tab, opened);
  }

  private tellOpened(page: Page, opened: Opened): void {
    if (opened.untold) {
      this.tellChanged(page, opened);
    }
    if (opened.recovered === true) {
      opened.recovered = false;
      this.shell.namesChanged(page);
      this.shell.notice(page, {
        level: 'info',
        message: strings.editor.recovered(opened.file),
      });
    } else if (opened.droppedRecovery === true) {
      opened.droppedRecovery = false;
      this.shell.namesChanged(page);
    }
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
        opened.stop = this.access.watch(file, () => {
          void this.inTurn(tab, () => this.changedOnDisk(tab, opened));
        });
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
    if (
      this.opened.get(tab) !== opened ||
      opened.saving ||
      stamp === opened.read.stamp
    ) {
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
      this.tellOpened(page, opened);
    }
    if (pages.length > 0) {
      void this.findSources(tab, opened);
    }
  }

  private changedOutside(tab: string, opened: Opened): void {
    if (!opened.outside) {
      opened.outside = true;
      const pages = this.shell.pagesShowing(tab);
      opened.untold = pages.length === 0;
      for (const page of pages) {
        this.tellChanged(page, opened);
      }
    }
  }

  private tellChanged(page: Page, opened: Opened): void {
    opened.untold = false;
    this.shell.notice(page, {
      level: 'info',
      message: strings.editor.changedOutside(opened.file),
    });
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
      this.changedOutside(tab, opened);
      return;
    }
    if (askOnEdit && opened.changed) {
      if (origin !== undefined) {
        this.ask(origin, tab, opened.file, {
          type: 'askReopen',
          tab,
          encoding: choice,
        });
      }
      return;
    }
    if (read.text !== undefined) {
      read.text.version = (opened.read.text?.version ?? 0) + 1;
      read.text.generation = this.nextGeneration(tab);
    }
    const wasUnsaved = this.unsaved(tab, opened.file);
    opened.read = read;
    opened.chosen = chosen;
    opened.outside = false;
    opened.untold = false;
    opened.kept = undefined;
    const wasChanged = opened.changed;
    opened.changed = false;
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
      for (const page of this.shell.pagesHolding(tab)) {
        this.shell.namesChanged(page);
      }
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
        this.sendText(page, message.tab, opened, text);
        return;
      case 'editText':
        this.edit(page, message.tab, opened, text, message.update);
        return;
      case 'editState': {
        const generation = message.generation ?? 0;
        if (
          message.version === text.version &&
          generation === text.generation &&
          typeof message.state === 'string' &&
          message.state.length <= maxKeptState
        ) {
          opened.kept = {
            version: message.version,
            generation,
            state: message.state,
          };
        }
        return;
      }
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
              this.ask(page, message.tab, opened.file, {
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
        if (hasSource(opened.endings, opened.read.encodings, message.file)) {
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
    this.changedTo(page, tab, opened, text.changed());
  }

  private sendText(
    page: Page,
    tab: string,
    opened: Opened,
    text: EditedText,
  ): void {
    const { kept, read } = opened;
    this.shell.post(page, {
      type: 'editedText',
      tab,
      shown: shownOf(read, text),
      ...(kept !== undefined &&
      kept.version === text.version &&
      kept.generation === text.generation
        ? { state: kept.state }
        : read.startAt !== undefined && { at: read.startAt }),
    });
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
      this.sendText(page, tab, opened, text);
      return;
    }
    this.changedTo(page, tab, opened, text.changed());
  }

  private changedTo(
    page: Page,
    tab: string,
    opened: Opened,
    changed: boolean,
  ): void {
    const { text } = opened.read;
    if (changed && text !== undefined) {
      keepCopy(this.access.recovery, tab, opened.file, text, opened.read.stamp);
    } else {
      this.access.recovery?.drop(recoveryKey(tab));
    }
    if (opened.changed === changed) {
      return;
    }
    opened.changed = changed;
    this.shell.post(page, { type: 'textChanged', tab, changed });
    this.shell.namesChanged(page);
  }

  private ask(
    page: Page,
    tab: string,
    file: string,
    message: EditorToWebview,
  ): void {
    if (this.shell.pagesShowing(tab).includes(page)) {
      this.shell.post(page, message);
    } else {
      this.shell.notice(page, {
        level: 'error',
        message: strings.editor.askedInTab(file),
      });
    }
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
          this.shell.namesChanged(page);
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
    }
    if (
      (opened.savingOver === undefined || opened.savingOver.stamp !== onDisk) &&
      (opened.outside || onDisk !== opened.read.stamp)
    ) {
      opened.savingOver = undefined;
      this.ask(page, tab, file, { type: 'askChangedOnDisk', tab });
      return false;
    }
    const prepared = text.prepareSave(savingRulesFor(opened.read.rules));
    if (!('bytes' in prepared.encoded)) {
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
      opened.saving = false;
      if (this.opened.get(tab) !== opened) {
        return false;
      }
      if (error instanceof ReadOnlyFile) {
        this.ask(page, tab, file, { type: 'askOverwrite', tab });
      } else if (error instanceof NotPutBack) {
        opened.savingOver = undefined;
        opened.read = {
          ...opened.read,
          size: bytes.length,
          stamp: bytesVersion(bytes),
        };
      } else {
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
    } finally {
      opened.saving = false;
    }
    const committed = text.commitSave(prepared);
    if (committed.appliedFixes) {
      text.generation = this.nextGeneration(tab);
      opened.kept = undefined;
    }
    opened.outside = false;
    this.changedTo(page, tab, opened, text.changed());
    if (wasMade && !opened.read.made) {
      this.shell.namesChanged(page);
    }
    for (const shownIn of this.shell.pagesShowing(tab)) {
      if (committed.appliedFixes) {
        this.shell.post(shownIn, {
          type: 'editedText',
          tab,
          shown: shownOf(opened.read, text),
          reloaded: true,
        });
      }
      if (committed.savedVersion !== undefined) {
        this.shell.post(shownIn, {
          type: 'textSaved',
          tab,
          version: committed.savedVersion,
        });
      }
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
    const text = opened?.read.text;
    if (opened === undefined || text === undefined) {
      return undefined;
    }
    if (opened.read.made) {
      return {
        refusal: strings.editor.notSavedToView(basename(opened.file)),
      };
    }
    return {
      start: { byte: text.byteAt(at), encoding: text.onDisk().encoding },
    };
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
