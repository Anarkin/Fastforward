import type { UserSettings } from '../shell/main/userSettings';
import { SettingsTool } from '../tools/settings/main/tool';
import type { AppliedSettings } from './settingsApplied';

export function settingsToolOf({
  userSettings,
  appliedSettings,
}: {
  readonly userSettings: UserSettings;
  readonly appliedSettings: AppliedSettings;
}): SettingsTool {
  return new SettingsTool({
    userSettings,
    applied: (before, after) => appliedSettings.applied(before, after),
    typing: () => appliedSettings.typing(),
  });
}
