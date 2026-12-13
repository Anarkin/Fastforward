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

export type PaintNudge = readonly [dx: number, dy: number];

export const paintKeymap = {
  selectTool: bind('Editing', strings.actions.paintSelect, { S: true }),
  textTool: bind('Editing', strings.actions.paintText, { T: true }),
  pencilTool: bind('Editing', strings.actions.paintPencil, { P: true }),
  rectangleTool: bind('Editing', strings.actions.paintRectangle, { R: true }),
  fillTool: bind('Editing', strings.actions.paintFill, { B: true }),
  save: bind(
    'Editing',
    strings.actions.savePaint,
    { 'Mod+S': true },
    { fields: true },
  ),
  saveToFolder: bind(
    'Editing',
    strings.actions.saveToSaveFolder,
    { 'Mod+Shift+S': true },
    { fields: true },
  ),
  undo: bind(
    'Editing',
    strings.actions.undo,
    { 'Mod+Z': true },
    { repeats: true },
  ),
  redo: bind(
    'Editing',
    strings.actions.redo,
    { 'Mod+Y': true, 'Mod+Shift+Z': true },
    { repeats: true },
  ),
  copyImage: bind('Editing', strings.actions.copyImage, { 'Mod+C': true }),
  pasteObject: bind('Editing', strings.actions.pastePaint, { 'Mod+V': true }),
  deleteObject: bind('Editing', strings.actions.deletePaint, {
    Delete: true,
    Backspace: true,
  }),
  nudgeObject: bind<PaintNudge>(
    'Editing',
    strings.actions.nudgePaint,
    {
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      'Shift+ArrowUp': [0, -10],
      'Shift+ArrowDown': [0, 10],
      'Shift+ArrowLeft': [-10, 0],
      'Shift+ArrowRight': [10, 0],
    },
    { repeats: true },
  ),
  leavePaint: bind('Editing', strings.actions.leavePaint, { Escape: true }),
  stopTyping: bind(
    'Editing',
    strings.actions.stopTypingPaint,
    { Escape: true, 'Mod+Enter': true },
    { fields: true },
  ),
  act: bind(undefined, strings.actions.paintSelect, {
    Click: true,
    'Shift+Click': true,
  }),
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
