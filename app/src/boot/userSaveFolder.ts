import { app } from 'electron';
import { resolvedSaveFolder } from '../lib/main/saveFolder';
import type { UserSettings } from '../shell/main/userSettings';

export function userSaveFolder(userSettings: UserSettings): string {
  return resolvedSaveFolder(userSettings.settings.saveFolder, () =>
    app.getPath('downloads'),
  );
}
