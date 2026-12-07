import { basename } from 'node:path';
import type { Page } from '../../../shell/main/toolContract';
import { strings } from '../../../lib/shared/strings';
import type { Sentence } from '../../../lib/shared/sentences';
import {
  type EditorToHost,
  type EditorToWebview,
  type EndingSource,
  type TextShown,
} from '../shared/protocol';
import {
  isTextEncoding,
  type TextEncoding,
} from '../../../components/encodings/shared/textEncodings';
import type { EditedText } from './editedText';
import type { EditingAccess, EditingShell } from './editingAccess';
import {
  hasRecoveredCopy,
  keepCopy,
  recoveredOf,
  recoveryKey,
} from './editedRecovery';
import { NotPutBack, ReadOnlyFile } from '../../../lib/main/fileSaving';
import { bytesVersion } from '../../../lib/main/fileVersions';
import {
  editingMessageOf,
  loadEditedFile,
  refusalOf,
  savedReadOf,
  saveErrorMessage,
  unencodableMessage,
  type Read,
} from './editingLoad';

const maxKeptState = 16 * 1024 * 1024;

export type EditingMessage = Extract<
  EditorToHost,
  {
    readonly type:
      | 'readEdited'
      | 'editText'
      | 'editState'
      | 'saveText'
      | 'reloadEdited'
      | 'saveIn'
      | 'reopenIn'
      | 'editSource';
  }
>;

export interface Overwriting {
  readonly readOnly?: boolean;
  readonly changed?: boolean;
}

export interface ViewedStart {
  readonly byte: number;
  readonly encoding?: TextEncoding;
}

const shownOf = (read: Read, text: EditedText): TextShown => ({
  ...text.shown(),
  ...read.rules,
});

interface Opened {
  readonly file: string;
  readonly readOnly: boolean;
  read: Read;
  chosen?: TextEncoding;
  endings?: readonly EndingSource[];
  changed: boolean;
  outside: boolean;
  untold: boolean;
  saving: boolean;
  kept?: {
    readonly version: number;
    readonly generation: number;
    readonly state: string;
  };
  recovered?: boolean;
  droppedRecovery?: boolean;
  savingOver?: { readonly stamp: string | undefined };
  stop: () => void;
}

const noWatching = () => {};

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
    const opened = await this.open(tab, file);
    if (this.opened.get(tab) !== opened) {
      return;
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
      const hadRecovered =
        active && read.text !== undefined && this.hasRecovered(tab, file);
      const recovered = active
        ? recoveredOf(this.access.recovery, tab, file, read.text)
        : undefined;
      const stamp = recovered?.hasStamp === true ? recovered.stamp : read.stamp;
      const outside =
        recovered !== undefined &&
        recovered.hasStamp &&
        recovered.stamp !== read.stamp;
      const finalRead =
        recovered === undefined
          ? read
          : { ...read, text: recovered.text, stamp };
      if (active && finalRead.text !== undefined) {
        finalRead.text.generation = this.nextGeneration(tab);
      }
      const opened: Opened = {
        file,
        readOnly: this.access.readOnly(file),
        read: finalRead,
        ...(start?.encoding !== undefined && { chosen: start.encoding }),
        changed: recovered !== undefined,
        outside,
        untold: outside,
        saving: false,
        stop: noWatching,
        ...(recovered !== undefined && { recovered: true }),
        ...(hadRecovered &&
          recovered === undefined && { droppedRecovery: true }),
      };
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
    if (read.text !== undefined) {
      read.text.version = (opened.read.text?.version ?? 0) + 1;
      read.text.generation = this.nextGeneration(tab);
    }
    opened.read = read;
    opened.chosen = chosen;
    opened.outside = false;
    opened.kept = undefined;
    for (const page of this.shell.pagesShowing(tab)) {
      this.changedTo(page, tab, opened, false);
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
    if (opened === undefined || !this.shell.holds(page, message.tab)) {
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
        await this.readAgain(message.tab, opened);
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
        this.saveIn(page, message.tab, opened, text, message);
        return;
      case 'reopenIn':
        if (message.encoding === 'auto' || isTextEncoding(message.encoding)) {
          const { encoding } = message;
          if (opened.changed && message.discard !== true) {
            this.ask(page, message.tab, opened.file, {
              type: 'askReopen',
              tab: message.tab,
              encoding,
            });
            return;
          }
          await this.inTurn(message.tab, () =>
            this.readAgain(message.tab, opened, encoding),
          );
        }
        return;
      case 'editSource':
        if (
          [...(opened.endings ?? []), ...(opened.read.encodings ?? [])]
            .flatMap((source) =>
              'file' in source && source.file !== undefined
                ? [source.file]
                : [],
            )
            .some((file) => file === message.file)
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
    if (
      (encoding !== 'auto' && !isTextEncoding(encoding)) ||
      typeof bom !== 'boolean'
    ) {
      return;
    }
    const wanted = encoding === 'auto' ? text.onDisk() : { encoding, bom };
    const tried = text.saveIn(wanted.encoding, wanted.bom);
    if ('keptIn' in tried) {
      this.shell.notice(page, {
        level: 'error',
        message: strings.editor.keptUnsaved(
          opened.file,
          wanted.encoding,
          tried.keptIn,
        ),
      });
      return;
    }
    if (!('bytes' in tried)) {
      this.shell.notice(page, {
        level: 'error',
        message: unencodableMessage(
          opened.file,
          wanted.encoding,
          tried.unencodable,
        ),
      });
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
    const before = this.saves.get(tab) ?? Promise.resolve();
    const turn = before.then(work);
    const ended = turn.catch(() => undefined);
    this.saves.set(tab, ended);
    void ended.then(() => {
      if (this.saves.get(tab) === ended) {
        this.saves.delete(tab);
      }
    });
    return turn;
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
    const checkpoint = text.checkpoint();
    const written = text.encoded();
    if (!('bytes' in written)) {
      this.shell.notice(page, {
        level: 'error',
        message: unencodableMessage(
          file,
          text.shown().encoding,
          written.unencodable,
        ),
      });
      return false;
    }
    opened.saving = true;
    try {
      await this.access.saveFile(
        file,
        written.bytes,
        overwriting.readOnly === true,
      );
    } catch (error) {
      opened.saving = false;
      if (error instanceof ReadOnlyFile) {
        this.ask(page, tab, file, { type: 'askOverwrite', tab });
      } else if (error instanceof NotPutBack) {
        opened.savingOver = undefined;
        opened.read = {
          ...opened.read,
          made: false,
          size: written.bytes.length,
          stamp: bytesVersion(written.bytes),
        };
      } else {
        this.shell.notice(page, {
          level: 'error',
          message: saveErrorMessage(file, error),
        });
      }
      return false;
    }
    text.saved(checkpoint);
    opened.savingOver = undefined;
    try {
      const updated = await savedReadOf(
        this.access,
        opened.read,
        written.bytes,
        text.target().encoding,
        opened.chosen,
      );
      opened.chosen = updated.chosen;
      opened.read = updated.read;
    } finally {
      opened.saving = false;
    }
    opened.outside = false;
    this.changedTo(page, tab, opened, text.changed());
    for (const shownIn of this.shell.pagesShowing(tab)) {
      this.postEditing(shownIn, tab, opened);
    }
    await this.changedOnDisk(tab, opened);
    return true;
  }

  unsaved(tab: string, file?: string): boolean {
    if (this.opened.get(tab)?.changed === true) {
      return true;
    }
    return file !== undefined && this.hasRecovered(tab, file);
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

  discardUnsaved(tabs: readonly string[] = []): void {
    for (const tab of new Set([...this.opened.keys(), ...tabs])) {
      this.access.recovery?.drop(recoveryKey(tab));
    }
  }

  discardTab(tab: string): void {
    this.access.recovery?.drop(recoveryKey(tab));
  }

  closed(tab: string): void {
    this.access.recovery?.drop(recoveryKey(tab));
    this.opened.get(tab)?.stop();
    this.opened.delete(tab);
    this.opening.delete(tab);
    this.generations.delete(tab);
  }
}
