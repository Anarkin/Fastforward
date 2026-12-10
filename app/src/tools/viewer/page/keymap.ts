import {
  viewedKeymap,
  type ViewMode,
} from '../../../components/viewer/page/keymap';
import { bind } from '../../../lib/shared/keymap';
import { strings } from '../../../lib/shared/strings';

export type { ViewMode };

export const viewerGroups = [
  'Scrolling',
  'Showing',
  'Text',
  'Zooming',
  'Searching',
] as const;

export const viewerKeymap = {
  ...viewedKeymap,
  version: bind('Showing', strings.actions.chooseVersion, { V: true }),
  compareVersions: bind('Showing', strings.actions.compareVersions, {
    'Shift+F3': true,
  }),
  edit: bind('Showing', strings.actions.editViewed, { F4: true }),
  refresh: bind('Showing', strings.actions.readFileAgain, {
    F2: true,
    'Ctrl+R': true,
  }),
  followLink: bind('Showing', strings.actions.followLink, { Click: true }),
  closeViewer: bind('Showing', strings.actions.closeViewer, { Escape: true }),
};
