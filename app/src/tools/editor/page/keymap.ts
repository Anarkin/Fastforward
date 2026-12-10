import { editingKeymap } from '../../../components/editing/page/keymap';
import { bind } from '../../../lib/shared/keymap';
import { strings } from '../../../lib/shared/strings';

export const editorGroups = [
  'Editing',
  'Moving',
  'Cursors',
  'Zooming',
  'Searching',
] as const;

export const editorKeymap = {
  save: bind(
    'Editing',
    strings.actions.saveFile,
    { 'Mod+S': true },
    { fields: true },
  ),
  undo: editingKeymap.undo,
  redo: editingKeymap.redo,
  newLine: editingKeymap.newLine,
  deleteCharacter: editingKeymap.deleteCharacter,
  deleteWord: editingKeymap.deleteWord,
  indent: editingKeymap.indent,
  tabLeaves: editingKeymap.tabLeaves,
  closeEditor: bind(
    'Editing',
    strings.actions.closeEditor,
    { Escape: true },
    { fields: true },
  ),
  viewEdited: bind('Editing', strings.actions.viewEdited, { F3: true }),
  compareVersions: bind('Editing', strings.actions.compareEditedVersions, {
    'Shift+F3': true,
  }),
  openHttp: bind(
    'Editing',
    strings.actions.openHttpRequest,
    { 'Alt+Enter': true },
    { fields: true },
  ),
  comment: editingKeymap.comment,
  moveLines: editingKeymap.moveLines,
  cursorCharacter: editingKeymap.cursorCharacter,
  cursorWord: editingKeymap.cursorWord,
  cursorRow: editingKeymap.cursorRow,
  cursorPage: editingKeymap.cursorPage,
  cursorFileEnd: editingKeymap.cursorFileEnd,
  rowStart: editingKeymap.rowStart,
  rowEnd: editingKeymap.rowEnd,
  goToLine: bind(
    'Moving',
    strings.actions.goToLine,
    { 'Ctrl+G': true },
    { fields: true },
  ),
  wheelSideways: editingKeymap.wheelSideways,
  selectAll: editingKeymap.selectAll,
  selectText: editingKeymap.selectText,
  addCursor: editingKeymap.addCursor,
  columnSelection: editingKeymap.columnSelection,
  nextOccurrence: editingKeymap.nextOccurrence,
  cursorRows: editingKeymap.cursorRows,
  singleCursor: editingKeymap.singleCursor,
  find: editingKeymap.find,
  replace: editingKeymap.replace,
  wheelZoom: editingKeymap.wheelZoom,
  zoom: editingKeymap.zoom,
  resetZoom: editingKeymap.resetZoom,
  match: editingKeymap.match,
  stopFinding: editingKeymap.stopFinding,
};
