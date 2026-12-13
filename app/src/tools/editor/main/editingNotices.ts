import type { Page } from '../../../shell/main/toolContract';
import { strings } from '../../../lib/shared/strings';
import type { EditingShell } from './editingAccess';
import type { Opened } from './editedRecovery';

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
