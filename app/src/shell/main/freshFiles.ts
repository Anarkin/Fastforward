import {
  freshSaveFile,
  type SaveFolderAccess,
} from '../../lib/main/saveFolder';
import type { ToolId } from '../shared/tools';
import type { Page, ShellAccess } from './toolContract';

export async function openFreshFile(
  shell: ShellAccess,
  page: Page,
  access: SaveFolderAccess,
  tool: ToolId,
  extension: string,
): Promise<void> {
  const fresh = await freshSaveFile(access, extension, (file) =>
    shell.shows(tool, file),
  );
  if ('refusal' in fresh) {
    shell.notice(page, { level: 'error', message: fresh.refusal });
    return;
  }
  await shell.open(page, tool, [fresh.file], true);
}
