import type { Page } from '../../../shell/main/toolContract';
import { strings } from '../../../lib/shared/strings';
import type { EditorToWebview } from '../shared/protocol';
import type { EditedText } from './editedText';
import type { EditingShell } from './editingAccess';
import type { Opened } from './editedRecovery';
import { shownOf } from './editingLoad';

function tellChanged(shell: EditingShell, page: Page, opened: Opened): void {
  opened.untold = false;
  shell.notice(page, {
    level: 'info',
    message:
      opened.gone === undefined
        ? strings.editor.changedOutside(opened.file)
        : strings.editor.goneOutside(opened.file),
  });
}

export function tellOutside(
  shell: EditingShell,
  tab: string,
  opened: Opened,
): void {
  const pages = shell.pagesShowing(tab);
  opened.untold = pages.length === 0;
  for (const page of pages) {
    tellChanged(shell, page, opened);
  }
}

export function tellOpened(
  shell: EditingShell,
  page: Page,
  opened: Opened,
): void {
  if (opened.untold) {
    tellChanged(shell, page, opened);
  }
  if (opened.recovered === true) {
    opened.recovered = false;
    shell.namesChanged(page);
    shell.notice(page, {
      level: 'info',
      message: strings.editor.recovered(opened.file),
    });
  } else if (opened.droppedRecovery === true) {
    opened.droppedRecovery = false;
    shell.namesChanged(page);
  }
}

export function askInTab(
  shell: EditingShell,
  page: Page,
  tab: string,
  file: string,
  message: EditorToWebview,
): void {
  if (shell.pagesShowing(tab).includes(page)) {
    shell.post(page, message);
  } else {
    shell.notice(page, {
      level: 'error',
      message: strings.editor.askedInTab(file),
    });
  }
}

export function postEditedText(
  shell: EditingShell,
  page: Page,
  tab: string,
  { kept, read }: Opened,
  text: EditedText,
): void {
  shell.post(page, {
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

export function postTextSaved(
  shell: EditingShell,
  page: Page,
  tab: string,
  text: EditedText,
  committed: {
    readonly savedVersion: number | undefined;
    readonly changes?: unknown;
  },
  fromGeneration: number,
): void {
  if (committed.savedVersion === undefined) {
    return;
  }
  shell.post(page, {
    type: 'textSaved',
    tab,
    version: committed.savedVersion,
    ...(text.generation > 0 && { generation: text.generation }),
    ...(committed.changes !== undefined && {
      fromGeneration,
      changes: committed.changes,
    }),
  });
}
