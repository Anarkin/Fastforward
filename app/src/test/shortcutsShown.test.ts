import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { diffKeymap } from '../components/diff/page/keymap';
import { editingKeymap } from '../components/editing/page/keymap';
import { viewedKeymap } from '../components/viewer/page/keymap';
import { findBindings } from '../lib/page/findKeys';
import { keymap } from '../lib/page/keymap';
import { zoomBindings } from '../lib/page/zoomKeys';
import type { Binding } from '../lib/shared/keymap';
import { shellKeymap } from '../shell/shared/keymap';
import { canvasKeymap } from '../tools/canvas/page/keymap';
import { captureKeymap } from '../tools/capture/page/keymap';
import { commanderKeymap } from '../tools/commander/page/keymap';
import { compareKeymap } from '../tools/diff/page/keymap';
import { editorKeymap } from '../tools/editor/page/keymap';
import { gitKeymap } from '../tools/git/page/keymap';
import { httpKeymap } from '../tools/http/page/keymap';
import { paintKeymap } from '../tools/paint/page/keymap';
import { settingsKeymap } from '../tools/settings/page/keymap';
import { sizerKeymap } from '../tools/sizer/page/keymap';
import { terminalKeymap } from '../tools/terminal/page/keymap';
import { viewerKeymap } from '../tools/viewer/page/keymap';

const sources = path.join(__dirname, '..');

const pages = ['tools', 'lib', 'components', 'shell'];

const filesOf = (folder: string) =>
  fs
    .readdirSync(path.join(sources, folder), {
      recursive: true,
      encoding: 'utf8',
    })
    .filter((file) => /\.tsx?$/.test(file))
    .map((file) => path.join(folder, file).split(path.sep).join('/'))
    .toSorted();

const pageFiles = pages.flatMap(filesOf);

const textOf = (file: string) =>
  fs.readFileSync(path.join(sources, file), 'utf8');

const keymaps: Readonly<
  Record<string, Readonly<Record<string, Binding<unknown>>>>
> = {
  keymap,
  shellKeymap,
  findBindings,
  zoomBindings,
  diffKeymap,
  editingKeymap,
  viewedKeymap,
  compareKeymap,
  viewerKeymap,
  editorKeymap,
  gitKeymap,
  commanderKeymap,
  terminalKeymap,
  canvasKeymap,
  captureKeymap,
  httpKeymap,
  paintKeymap,
  settingsKeymap,
  sizerKeymap,
};

const named = Object.entries(keymaps).flatMap(([map, bindings]) =>
  Object.entries(bindings).map(([name, binding]) => ({
    id: `${map}.${name}`,
    binding,
  })),
);

const ownerOf = (binding: Binding<unknown>) =>
  named.find((each) => each.binding === binding)?.id ?? '';

const owned = [...new Set(named.map(({ binding }) => ownerOf(binding)))];

const keysAlone: readonly string[] = [
  'canvasKeymap.close',
  'canvasKeymap.connect',
  'canvasKeymap.cursorCharacter',
  'canvasKeymap.cursorPage',
  'canvasKeymap.cursorRow',
  'canvasKeymap.cursorTextEnd',
  'canvasKeymap.cursorWord',
  'canvasKeymap.delete',
  'canvasKeymap.deleteCharacter',
  'canvasKeymap.deleteWord',
  'canvasKeymap.find',
  'canvasKeymap.home',
  'canvasKeymap.indent',
  'canvasKeymap.leave',
  'canvasKeymap.move',
  'canvasKeymap.moveLines',
  'canvasKeymap.newLine',
  'canvasKeymap.pan',
  'canvasKeymap.panAcross',
  'canvasKeymap.panHeld',
  'canvasKeymap.panHeldDrag',
  'canvasKeymap.paste',
  'canvasKeymap.placeCaret',
  'canvasKeymap.placeGroup',
  'canvasKeymap.placeText',
  'canvasKeymap.point',
  'canvasKeymap.redo',
  'canvasKeymap.resize',
  'canvasKeymap.rowEnd',
  'canvasKeymap.rowStart',
  'canvasKeymap.save',
  'canvasKeymap.select',
  'canvasKeymap.selectAll',
  'canvasKeymap.selectAllText',
  'canvasKeymap.selectArea',
  'canvasKeymap.showGrid',
  'canvasKeymap.stopTyping',
  'canvasKeymap.typeIn',
  'canvasKeymap.undo',
  'captureKeymap.cancel',
  'captureKeymap.copyImage',
  'captureKeymap.openInPaint',
  'captureKeymap.recordVideo',
  'captureKeymap.selectArea',
  'captureKeymap.selectScreen',
  'captureKeymap.startOrStop',
  'commanderKeymap.compare',
  'commanderKeymap.copyPaths',
  'commanderKeymap.edit',
  'commanderKeymap.groupByColor',
  'commanderKeymap.layout',
  'commanderKeymap.openWithSevenZip',
  'commanderKeymap.view',
  'shellKeymap.about',
  'shellKeymap.newWindow',
  'shellKeymap.shortcuts',
  'commanderKeymap.bookmarks',
  'commanderKeymap.changeFiles',
  'commanderKeymap.changeFilesTab',
  'commanderKeymap.contextMenu',
  'commanderKeymap.copyAs',
  'commanderKeymap.copyNames',
  'commanderKeymap.copyToClipboard',
  'commanderKeymap.countSizes',
  'commanderKeymap.deleteItems',
  'commanderKeymap.drive',
  'commanderKeymap.duplicates',
  'commanderKeymap.emptyBin',
  'commanderKeymap.filter',
  'commanderKeymap.filterLetter',
  'commanderKeymap.filterMove',
  'commanderKeymap.flatView',
  'commanderKeymap.goTo',
  'commanderKeymap.history',
  'commanderKeymap.invertMarks',
  'commanderKeymap.leaveFilter',
  'commanderKeymap.markAll',
  'commanderKeymap.markClick',
  'commanderKeymap.markExtension',
  'commanderKeymap.markMoving',
  'commanderKeymap.markPattern',
  'commanderKeymap.moveAcross',
  'commanderKeymap.newFile',
  'commanderKeymap.newFolder',
  'commanderKeymap.openFolder',
  'commanderKeymap.openOnSide',
  'commanderKeymap.packItems',
  'commanderKeymap.parentFolder',
  'commanderKeymap.paste',
  'commanderKeymap.renameItem',
  'commanderKeymap.reread',
  'commanderKeymap.searchFiles',
  'commanderKeymap.selectItem',
  'commanderKeymap.showHidden',
  'commanderKeymap.side',
  'commanderKeymap.sort',
  'commanderKeymap.stopFiltering',
  'commanderKeymap.stopReading',
  'commanderKeymap.testArchives',
  'commanderKeymap.toggleMark',
  'commanderKeymap.transferItems',
  'compareKeymap.closeCompare',
  'compareKeymap.refresh',
  'diffKeymap.change',
  'diffKeymap.find',
  'diffKeymap.language',
  'diffKeymap.selectAll',
  'diffKeymap.selectText',
  'diffKeymap.showWhitespace',
  'diffKeymap.sideways',
  'diffKeymap.wheelSideways',
  'diffKeymap.wrap',
  'editingKeymap.addCursor',
  'editingKeymap.columnSelection',
  'editingKeymap.comment',
  'editingKeymap.cursorCharacter',
  'editingKeymap.cursorFileEnd',
  'editingKeymap.cursorPage',
  'editingKeymap.cursorRow',
  'editingKeymap.cursorRows',
  'editingKeymap.cursorWord',
  'editingKeymap.deleteCharacter',
  'editingKeymap.deleteWord',
  'editingKeymap.find',
  'editingKeymap.indent',
  'editingKeymap.moveLines',
  'editingKeymap.newLine',
  'editingKeymap.nextOccurrence',
  'editingKeymap.redo',
  'editingKeymap.replace',
  'editingKeymap.rowEnd',
  'editingKeymap.rowStart',
  'editingKeymap.selectAll',
  'editingKeymap.selectText',
  'editingKeymap.singleCursor',
  'editingKeymap.tabLeaves',
  'editingKeymap.undo',
  'editingKeymap.wheelSideways',
  'editorKeymap.closeEditor',
  'editorKeymap.compareVersions',
  'editorKeymap.goToLine',
  'editorKeymap.openHttp',
  'editorKeymap.save',
  'editorKeymap.viewEdited',
  'findBindings.match',
  'findBindings.stopFinding',
  'gitKeymap.column',
  'gitKeymap.commits',
  'gitKeymap.places',
  'gitKeymap.compare',
  'gitKeymap.folder',
  'gitKeymap.folderLevel',
  'gitKeymap.head',
  'gitKeymap.merge',
  'gitKeymap.message',
  'gitKeymap.navigate',
  'gitKeymap.parent',
  'gitKeymap.peekStep',
  'gitKeymap.pin',
  'gitKeymap.refresh',
  'gitKeymap.selectAllFiles',
  'gitKeymap.selectFiles',
  'gitKeymap.toFiles',
  'gitKeymap.upstream',
  'gitKeymap.viewFile',
  'gitKeymap.worktree',
  'httpKeymap.cancel',
  'httpKeymap.chooseFileField',
  'httpKeymap.find',
  'httpKeymap.focusUrl',
  'httpKeymap.send',
  'httpKeymap.sendUrl',
  'paintKeymap.act',
  'paintKeymap.closePaint',
  'paintKeymap.copyImage',
  'paintKeymap.deleteObject',
  'paintKeymap.fillTool',
  'paintKeymap.leavePaint',
  'paintKeymap.nudgeObject',
  'paintKeymap.pasteObject',
  'paintKeymap.pencilTool',
  'paintKeymap.rectangleTool',
  'paintKeymap.redo',
  'paintKeymap.refresh',
  'paintKeymap.save',
  'paintKeymap.saveToFolder',
  'paintKeymap.selectTool',
  'paintKeymap.stopTyping',
  'paintKeymap.textTool',
  'paintKeymap.undo',
  'settingsKeymap.clear',
  'settingsKeymap.commit',
  'settingsKeymap.find',
  'settingsKeymap.revert',
  'sizerKeymap.cancel',
  'sizerKeymap.open',
  'sizerKeymap.pickPreset',
  'keymap.close',
  'keymap.dialogButton',
  'keymap.dialogFocus',
  'keymap.drag',
  'keymap.go',
  'keymap.menuFilter',
  'keymap.menuItem',
  'keymap.move',
  'keymap.page',
  'keymap.removeItem',
  'keymap.result',
  'keymap.submenu',
  'keymap.submit',
  'shellKeymap.closeTab',
  'shellKeymap.devTools',
  'shellKeymap.dismissNotice',
  'shellKeymap.mainMenu',
  'shellKeymap.moveTab',
  'shellKeymap.newTab',
  'shellKeymap.openIn',
  'shellKeymap.quit',
  'shellKeymap.shortcutsGroup',
  'shellKeymap.shortcutsPage',
  'shellKeymap.shortcutsTool',
  'shellKeymap.tab',
  'terminalKeymap.copy',
  'terminalKeymap.find',
  'terminalKeymap.leftToApp',
  'terminalKeymap.paste',
  'terminalKeymap.wheelZoom',
  'viewedKeymap.encoding',
  'viewedKeymap.find',
  'viewedKeymap.language',
  'viewedKeymap.panImage',
  'viewedKeymap.realSize',
  'viewedKeymap.scroll',
  'viewedKeymap.scrollSideways',
  'viewedKeymap.selectAll',
  'viewedKeymap.selectText',
  'viewedKeymap.showWhitespace',
  'viewedKeymap.viewAs',
  'viewedKeymap.wheelSideways',
  'viewedKeymap.wrap',
  'viewerKeymap.closeViewer',
  'viewerKeymap.compareVersions',
  'viewerKeymap.edit',
  'viewerKeymap.followLink',
  'viewerKeymap.refresh',
  'viewerKeymap.version',
  'zoomBindings.resetZoom',
  'zoomBindings.wheelZoom',
  'zoomBindings.zoom',
];

suite('Shortcuts shown', () => {
  test('writes out no keys in a menu or a tooltip, as the list of shortcuts alone names keys', () => {
    assert.deepStrictEqual(
      pageFiles.filter((file) =>
        /\b(?:keys|stepKeys)(?:=\{?|:)\s*\[?\s*['"`]/.test(textOf(file)),
      ),
      [],
    );
    assert.deepStrictEqual(
      pageFiles.filter((file) => textOf(file).includes('data-tip-keys')),
      [],
    );
  });

  test('shows the keys of no binding in a menu, the list of shortcuts alone naming keys, and lists every binding, so a binding added is looked at', () => {
    const passed = new Set(
      pageFiles.flatMap((file) =>
        [...textOf(file).matchAll(/keysOf\(\s*(\w+\.\w+)/g)].map(
          (call) => call[1],
        ),
      ),
    );
    const shown = owned.filter((id) =>
      named.some(
        ({ id: alias, binding }) =>
          ownerOf(binding) === id && passed.has(alias),
      ),
    );
    assert.deepStrictEqual([...shown], []);
    assert.deepStrictEqual(
      owned.filter((id) => !shown.includes(id)).toSorted(),
      keysAlone.toSorted(),
    );
  });
});
