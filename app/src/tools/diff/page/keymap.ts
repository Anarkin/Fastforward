import { bind } from '../../../lib/shared/keymap';
import { strings } from '../../../lib/shared/strings';
import { diffKeymap } from '../../../components/diff/page/keymap';

export const diffGroups = ['Diff', 'Zooming', 'Searching'] as const;

export const compareKeymap = {
  change: diffKeymap.change,
  sideways: diffKeymap.sideways,
  wheelSideways: diffKeymap.wheelSideways,
  selectAll: diffKeymap.selectAll,
  selectText: diffKeymap.selectText,
  wrap: diffKeymap.wrap,
  showWhitespace: diffKeymap.showWhitespace,
  language: diffKeymap.language,
  wheelZoom: diffKeymap.wheelZoom,
  zoom: diffKeymap.zoom,
  resetZoom: diffKeymap.resetZoom,
  find: diffKeymap.find,
  match: diffKeymap.match,
  stopFinding: diffKeymap.stopFinding,
  closeCompare: bind('Diff', strings.actions.closeCompare, { Escape: true }),
  refresh: bind('Diff', strings.actions.compareAgain, {
    F2: true,
    'Ctrl+R': true,
  }),
};
