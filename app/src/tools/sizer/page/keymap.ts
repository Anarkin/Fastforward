import { bind } from '../../../lib/shared/keymap';
import { strings } from '../../../lib/shared/strings';

export const sizerGroups = ['Sizing'] as const;

export const sizerKeymap = {
  open: bind('Sizing', strings.actions.openSizer, {
    'Ctrl+Shift+Í': true,
  }),
  pickPreset: bind('Sizing', strings.actions.pickSizerPreset, {
    Digit: true,
  }),
  cancel: bind('Sizing', strings.actions.closeSizer, {
    Escape: true,
    RightClick: true,
  }),
};
