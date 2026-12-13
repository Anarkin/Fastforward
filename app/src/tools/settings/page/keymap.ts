import { bind } from '../../../lib/shared/keymap';
import { strings } from '../../../lib/shared/strings';

export const settingsGroups = ['Editing', 'Searching'] as const;

export const settingsKeymap = {
  commit: bind(
    'Editing',
    strings.actions.commitSetting,
    { Enter: true },
    { fields: true },
  ),
  revert: bind(
    'Editing',
    strings.actions.revertSetting,
    { Escape: true },
    { fields: true },
  ),
  find: bind(
    'Searching',
    strings.actions.findSetting,
    { 'Mod+F': true },
    { fields: true },
  ),
  clear: bind(
    'Searching',
    strings.actions.clearSettingSearch,
    { Escape: true },
    { fields: true },
  ),
};
