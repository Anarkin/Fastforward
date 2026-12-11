import { viewedKeymap } from '../../../components/viewer/page/keymap';
import { zoomBindings } from '../../../lib/page/zoomKeys';
import { bind } from '../../../lib/shared/keymap';
import { strings } from '../../../lib/shared/strings';

export const paintGroups = [
  'Editing',
  'Scrolling',
  'Showing',
  'Zooming',
] as const;

export const paintKeymap = {
  saveToFolder: bind(
    'Editing',
    strings.actions.saveToSaveFolder,
    { 'Mod+Shift+S': true },
    { fields: true },
  ),
  copyImage: bind('Editing', strings.actions.copyImage, { 'Mod+C': true }),
  scroll: viewedKeymap.scroll,
  scrollSideways: viewedKeymap.scrollSideways,
  wheelSideways: viewedKeymap.wheelSideways,
  ...zoomBindings,
  panImage: viewedKeymap.panImage,
  realSize: viewedKeymap.realSize,
  refresh: bind('Showing', strings.actions.readFileAgain, {
    F2: true,
    'Ctrl+R': true,
  }),
  closePaint: bind('Showing', strings.actions.closePaint, { Escape: true }),
};
