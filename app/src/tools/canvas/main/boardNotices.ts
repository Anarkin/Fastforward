import type { Page, ShellAccess } from '../../../shell/main/toolContract';
import type { Sentence } from '../../../lib/shared/sentences';
import { strings } from '../../../lib/shared/strings';
import type { HeldBoard } from './recovery';

type NoticeShell = Pick<ShellAccess, 'notice'>;

function tellEach(
  shell: NoticeShell,
  pages: readonly Page[],
  message: Sentence,
): void {
  for (const page of pages) {
    shell.notice(page, { level: 'info', message });
  }
}

export function tellChangedOutside(
  shell: NoticeShell,
  pages: readonly Page[],
  file: string,
): void {
  tellEach(shell, pages, strings.editor.changedOutside(file));
}

export function tellGone(
  shell: NoticeShell,
  pages: readonly Page[],
  held: HeldBoard,
): void {
  held.untoldGone = pages.length === 0;
  tellEach(shell, pages, strings.canvas.goneOutside(held.file));
}

export function tellSkipped(
  shell: NoticeShell,
  page: Page,
  file: string,
  skipped: number,
): void {
  shell.notice(page, {
    level: 'info',
    message: strings.canvas.skipped(file, skipped),
  });
}

export function tellOutsideVault(
  shell: NoticeShell,
  pages: readonly Page[],
  outside: readonly string[],
  root: string,
): void {
  tellEach(shell, pages, strings.canvas.outsideVault(outside, root));
}

export function tellOpenedNotices(
  shell: NoticeShell,
  page: Page,
  held: HeldBoard,
): void {
  if (held.recovered === true) {
    held.recovered = false;
    tellEach(shell, [page], strings.editor.recovered(held.file));
  }
  if (held.untoldOutside === true) {
    held.untoldOutside = false;
    tellChangedOutside(shell, [page], held.file);
  }
  if (held.untoldGone === true) {
    tellGone(shell, [page], held);
  }
}
