import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { shellKeymap } from '../../../../shell/shared/keymap';
import { keymap } from '../../../../lib/page/keymap';
import type { Binding } from '../../../../lib/shared/keymap';
import { gitKeymap } from '../../../../tools/git/page/keymap';
import { compareKeymap } from '../../../../tools/diff/page/keymap';
import { commanderKeymap } from '../../../../tools/commander/page/keymap';
import { viewerKeymap } from '../../../../tools/viewer/page/keymap';
import { editorKeymap } from '../../../../tools/editor/page/keymap';
import { captureKeymap } from '../../../../tools/capture/page/keymap';
import { httpKeymap } from '../../../../tools/http/page/keymap';
import { paintKeymap } from '../../../../tools/paint/page/keymap';
import { settingsKeymap } from '../../../../tools/settings/page/keymap';
import { sizerKeymap } from '../../../../tools/sizer/page/keymap';
import { terminalKeymap } from '../../../../tools/terminal/page/keymap';
import {
  shortcutEntries,
  shortcutEntriesFor,
} from '../../../../shell/page/toolShortcuts';
import { entry, contents } from './shortcutsFixtures';

suite('Shortcuts popup', () => {
  test('lists the shortcuts of every tab first, as General, then the background tools, then the tools, the viewer, the diff, the editor, the canvas, HTTP, Paint and Settings apart from the commander and git they open in', () => {
    assert.deepStrictEqual(
      shortcutEntries.map((each) => [each.id, each.title, each.groups.length]),
      [
        ['everywhere', 'General', 3],
        ['awake', 'Awake', 0],
        ['capture', 'Capture', 1],
        ['sizer', 'Sizer', 1],
        ['terminal', 'Terminal', 4],
        ['commander', 'Commander', 7],
        ['git', 'Git', 5],
        ['viewer', 'Viewer', 5],
        ['diff', 'Diff', 3],
        ['editor', 'Editor', 5],
        ['canvas', 'Canvas', 6],
        ['http', 'HTTP', 3],
        ['paint', 'Paint', 4],
        ['settings', 'Settings', 2],
      ],
    );
  });

  test("groups each tool's shortcuts by what they are for rather than where on the screen they work", () => {
    assert.deepStrictEqual(
      shortcutEntries.map((each) => [
        each.title,
        each.groups.map((group) => group.title),
      ]),
      [
        ['General', ['Tabs', 'App', 'Lists and popups']],
        ['Awake', []],
        ['Capture', ['Capturing']],
        ['Sizer', ['Sizing']],
        ['Terminal', ['Clipboard', 'Zoom', 'Searching', 'Kept from the shell']],
        [
          'Commander',
          [
            'Moving around',
            'Listing',
            'Filtering',
            'Marking',
            'File operations',
            'Viewing and comparing',
            'Archives',
          ],
        ],
        [
          'Git',
          ['Moving around', 'Commits', 'Commit messages', 'Files', 'Searching'],
        ],
        [
          'Viewer',
          ['Scrolling', 'Showing the file', 'Text', 'Zoom', 'Searching'],
        ],
        ['Diff', ['Diff', 'Zoom', 'Searching']],
        [
          'Editor',
          [
            'Editing',
            'Moving around',
            'Cursors and selections',
            'Zoom',
            'Searching',
          ],
        ],
        [
          'Canvas',
          [
            'Creating',
            'Editing',
            'Typing in a node',
            'Moving around',
            'Zoom',
            'Searching',
          ],
        ],
        ['HTTP', ['Requests', 'Zoom', 'Searching']],
        ['Paint', ['Editing', 'Scrolling', 'Showing the file', 'Zoom']],
        ['Settings', ['Editing', 'Searching']],
      ],
    );
  });

  test('lists what makes a node of the canvas under Creating: a text node, a group, and a link or files from the clipboard, as pasting them is told by no menu', () => {
    const canvas = shortcutEntries.find((each) => each.id === 'canvas');
    const creating = canvas?.groups.find((group) => group.title === 'Creating');
    assert.deepStrictEqual(
      creating?.bindings.map((binding) => Object.keys(binding.keys)),
      [['Mod+1'], ['Mod+2'], ['Mod+V']],
    );
  });

  test("lists every binding with a group once, under the tool whose keymap has it, git's keys of the diff under Diff alone with the comparison's, and none without one", () => {
    const keymaps: [string, Readonly<Record<string, Binding<unknown>>>][] = [
      ['everywhere', { ...shellKeymap, ...keymap }],
      ['commander', commanderKeymap],
      ['viewer', viewerKeymap],
      ['editor', editorKeymap],
      [
        'git',
        Object.fromEntries(
          Object.entries(gitKeymap).filter(
            ([, binding]) => binding.group !== 'Diff',
          ),
        ),
      ],
      ['diff', compareKeymap],
      ['http', httpKeymap],
      ['paint', paintKeymap],
      ['settings', settingsKeymap],
      ['capture', captureKeymap],
      ['sizer', sizerKeymap],
      ['terminal', terminalKeymap],
    ];
    for (const [id, bindings] of keymaps) {
      const listed = entry(id).groups.flatMap((group) => group.bindings);
      const grouped = Object.values(bindings).filter(
        (binding) => binding.group !== undefined,
      );
      assert.strictEqual(listed.length, grouped.length, id);
      assert.deepStrictEqual(new Set(listed), new Set(grouped), id);
    }
    assert.ok(
      Object.values(gitKeymap)
        .filter((binding) => binding.group === 'Diff')
        .every((binding) =>
          entry('diff')
            .groups.flatMap((group) => group.bindings)
            .includes(binding),
        ),
    );
  });

  test('leaves the developer tools and the keys moving through the shortcuts themselves off the list, though their keys still work', () => {
    const listed = shortcutEntries.flatMap((each) =>
      each.groups.flatMap((group) => group.bindings),
    );
    for (const binding of [
      shellKeymap.devTools,
      shellKeymap.shortcutsTool,
      shellKeymap.shortcutsGroup,
      shellKeymap.shortcutsPage,
    ]) {
      assert.ok(!listed.includes(binding), binding.action);
    }
    assert.deepStrictEqual(shellKeymap.devTools.keys, { 'Mod+Shift+I': true });
  });

  test("puts the commander's keys for moving around, the list, the filter, marking, the files, viewing and archives each in a group of its own", () => {
    assert.deepStrictEqual(contents('commander'), [
      [
        'Moving around',
        [
          'Open the selected folder, or the selected file in its app',
          'Select the item clicked',
          'Go up to the parent folder',
          'Back or forward through the folders of the side',
          'Open the bookmarks of the side, to go to one or to bookmark the folder of the side',
          'Go to a folder by typing or pasting its path, or to the folder of a file with the file selected',
          'Move to the thumbnail on the left or right',
          'Go to the other side',
          'Choose the drive of the left or right side',
          'Open the selected folder, or the one you are in, on the left or right side',
        ],
      ],
      [
        'Listing',
        [
          'Show the side as details or as thumbnails',
          'Sort by a column, or reverse the order',
          'Group the files of the side by their colors, or stop',
          'Show only the files of the side that have a copy of the same content, grouped, or every file again',
          'Show or hide the hidden files',
          'List the files of every folder in the folder of the side, or the folder alone again',
          'Search for files and folders by name or file contents and show the matches in the side',
          'Count the sizes of the folders of the side',
          'Stop reading the folders of the side listed flat, searching them, or counting the sizes of its folders',
          'Read the folder of the side again',
        ],
      ],
      [
        'Filtering',
        [
          'Filter the folder by name',
          'Filter the folder by the letters typed with Alt',
          'Clear the filter',
        ],
      ],
      [
        'Marking',
        [
          'Mark or unmark the selected file and move down, counting with Space the size of a folder it marks',
          'Mark the files passed while moving, or unmark them',
          'Mark every file, or unmark them all once all are marked',
          'Mark the files and folders whose names match a pattern, or unmark them with minus',
          'Mark the files with the extension of the selected one, or unmark them with minus',
          'Mark the files and folders not marked, and unmark those marked',
          'Mark or unmark a file, or mark the files up to it',
        ],
      ],
      [
        'File operations',
        [
          'Copy the marked items, or the selected one, into the folder of the other side, or move them there with F6',
          'Rename the selected file or folder',
          'Open Change files to batch-rename, edit dates and attributes, or resize marked images',
          'Copy the selected file or folder under a new name into the folder of the other side',
          'Make a folder in the folder of the side',
          'Edit a new file in the folder of the side, made once saved',
          'Move the marked items, or the selected one, to the Recycle Bin, or with Shift delete them permanently',
          'Empty the Recycle Bin after confirming',
          'Put the marked items, or the selected one, on the clipboard, to paste them here or into another app',
          'Copy the files on the clipboard into the folder of the side',
          'Copy the paths of the marked items, or of the selected one, as text, or the path of the folder of the side on ..',
          'Copy the names of the marked items, or of the selected one, as text, or the name of the folder of the side on ..',
          'Show the menu of the marked items, the one clicked or selected, or the folder of the side',
        ],
      ],
      [
        'Viewing and comparing',
        [
          'View the selected file in a tab of its own',
          'Edit the selected file in a tab of its own',
          'Compare the marked files, or the selected file of each side, in a diff tab',
        ],
      ],
      [
        'Archives',
        [
          'Open the selected file with 7-Zip, going into it as a folder',
          'Pack the marked items, or the selected one, into an archive in the folder of the other side',
          'Test the marked archives, or the selected one, against the checksum of every file in them',
        ],
      ],
    ]);
  });

  test("gives the file viewer's keys for the text a group of their own, as they change nothing else, and those showing and closing the file another", () => {
    assert.deepStrictEqual(contents('viewer'), [
      [
        'Scrolling',
        [
          'Scroll by a row, a page, or to the start or end',
          'Scroll sideways',
          'Scroll sideways with the wheel',
        ],
      ],
      [
        'Showing the file',
        [
          'View the file as hex, text or a preview',
          'Move around an image larger than the viewer',
          'Show an image at its real size, or fit it to the viewer',
          'Choose the version of the file to show, as git keeps them',
          'Compare the version shown with the one before it',
          'Edit the file being viewed in this tab',
          'Read the file again',
          'Follow a link of a Markdown preview',
          'Close the file being viewed',
        ],
      ],
      [
        'Text',
        [
          'Choose the encoding of the text',
          'Choose the language the text is colored in',
          'Turn line wrapping on or off',
          'Show or hide whitespace',
          'Select the whole file',
          'Select text, or reach from where the selection began',
        ],
      ],
      [
        'Zoom',
        ['Zoom in or out with the wheel', 'Zoom in or out', 'Reset the zoom'],
      ],
      [
        'Searching',
        [
          'Search the file, or with F3 go to the next match',
          'Next or previous match',
          'Close the search',
        ],
      ],
    ]);
  });

  test("puts git's moves between columns and worktrees together, every move between commits under Commits, and the search keys of the columns and the diff under Searching", () => {
    assert.deepStrictEqual(contents('git'), [
      [
        'Moving around',
        [
          'Next or previous worktree',
          'Next or previous column',
          'Show or hide the commit list',
        ],
      ],
      [
        'Commits',
        [
          'Select the checked-out commit',
          'Select the upstream of the checked-out branch',
          'Select the first parent',
          'Go back or forward through the selected commits',
          'Expand or collapse the selected merge',
          'Compare with the selected commit',
          'Read the repository again',
          'Go to a bookmark, a branch, a tag or a commit',
        ],
      ],
      [
        'Commit messages',
        [
          "Hold to peek at a commit's message",
          'Pin it, to scroll or copy it',
          'Peek through the commits',
        ],
      ],
      [
        'Files',
        [
          'Open or close a folder',
          'Collapse folders to a depth, or 0 to expand all',
          'Select multiple files or a range of files',
          'Select every file in the section',
          'View the file shown in a tab of its own',
          'Go from the file filter to the files',
        ],
      ],
      [
        'Searching',
        [
          "Search the column you're in",
          'Next or previous match',
          'Close the search',
        ],
      ],
    ]);
    assert.deepStrictEqual(contents('diff'), [
      [
        'Diff',
        [
          'Next or previous change',
          'Scroll sideways, then change column at the edge',
          'Scroll sideways with the wheel',
          'Select the whole side',
          'Select text, or reach from where the selection began',
          'Turn line wrapping on or off',
          'Show or hide whitespace',
          'Choose the language the text is colored in',
          'Close the files being compared',
          'Compare the files again',
        ],
      ],
      [
        'Zoom',
        ['Zoom in or out with the wheel', 'Zoom in or out', 'Reset the zoom'],
      ],
      [
        'Searching',
        [
          "Search the column you're in",
          'Next or previous match',
          'Close the search',
        ],
      ],
    ]);
  });

  test('lists the keys the terminal keeps from the shell, those of its search, and those that work in every tab, every list and every popup', () => {
    assert.deepStrictEqual(contents('terminal'), [
      ['Clipboard', ['Copy the selection', 'Paste']],
      [
        'Zoom',
        [
          'Zoom in or out with the wheel, with Shift too while a program takes the wheel',
          'Zoom in or out',
          'Reset the zoom',
        ],
      ],
      [
        'Searching',
        [
          'Search the output of the terminal',
          'Next or previous match',
          'Close the search',
        ],
      ],
      ['Kept from the shell', ['Go to the app rather than the shell']],
    ]);
    assert.deepStrictEqual(contents('everywhere'), [
      [
        'Tabs',
        [
          'Open a new tab',
          'Open a new window',
          'Path Menu',
          'Next or previous tab',
          'Close a tab',
          'Move a tab among the tabs',
          'Remove a recent item from a menu',
        ],
      ],
      [
        'App',
        [
          'Open the main menu',
          'Close the newest notice',
          'Show or hide these shortcuts',
          'Show About',
          'Quit the app',
        ],
      ],
      [
        'Lists and popups',
        [
          'Move in a list',
          'Move a page, or to either end',
          'Close a menu or popup',
          'Move between the controls of a popup',
        ],
      ],
    ]);
  });

  test('substitutes the live configured Capture shortcut in F1 and omits the trigger row when Capture is disabled', () => {
    const custom = shortcutEntriesFor('Ctrl+Shift+C').find(
      (each) => each.id === 'capture',
    );
    assert.deepStrictEqual(
      custom?.groups[0]?.bindings.map((binding) => Object.keys(binding.keys)),
      [
        ['Ctrl+Shift+C'],
        ['Drag'],
        ['Click'],
        ['Mod+C', 'C'],
        ['E'],
        ['V'],
        ['Escape', 'RightClick'],
      ],
    );

    const disabled = shortcutEntriesFor('').find(
      (each) => each.id === 'capture',
    );
    assert.deepStrictEqual(
      disabled?.groups[0]?.bindings.map((binding) => Object.keys(binding.keys)),
      [
        ['Drag'],
        ['Click'],
        ['Mod+C', 'C'],
        ['E'],
        ['V'],
        ['Escape', 'RightClick'],
      ],
    );
  });

  test('substitutes the live configured Sizer shortcut in F1 and omits the trigger row when Sizer is disabled', () => {
    const custom = shortcutEntriesFor('Ctrl+Í', false, true, 'Ctrl+Alt+S').find(
      (each) => each.id === 'sizer',
    );
    assert.deepStrictEqual(
      custom?.groups[0]?.bindings.map((binding) => Object.keys(binding.keys)),
      [['Ctrl+Alt+S'], ['Digit'], ['Escape', 'RightClick']],
    );

    const disabled = shortcutEntriesFor('Ctrl+Í', false, true, '').find(
      (each) => each.id === 'sizer',
    );
    assert.deepStrictEqual(
      disabled?.groups[0]?.bindings.map((binding) => Object.keys(binding.keys)),
      [['Digit'], ['Escape', 'RightClick']],
    );
  });

  test('lists only Mod+V for terminal paste on macOS and both Mod+V and Ctrl+Shift+V elsewhere', () => {
    assert.deepStrictEqual(terminalPasteKeys(false), ['Mod+V', 'Ctrl+Shift+V']);
    assert.deepStrictEqual(terminalPasteKeys(true), ['Mod+V']);
  });

  test('names the Recycle Bin on Windows and the Trash elsewhere for commander delete', () => {
    assert.strictEqual(
      commanderDeleteAction(true),
      'Move the marked items, or the selected one, to the Recycle Bin, or with Shift delete them permanently',
    );
    assert.strictEqual(
      commanderDeleteAction(false),
      'Move the marked items, or the selected one, to the Trash, or with Shift delete them permanently',
    );
  });

  test('names the Recycle Bin on Windows and the Trash elsewhere for commander empty bin, adding Mod+Shift+Backspace on macOS only', () => {
    assert.deepStrictEqual(commanderEmptyBin(false, true), {
      action: 'Empty the Recycle Bin after confirming',
      keys: ['Mod+Shift+Delete'],
    });
    assert.deepStrictEqual(commanderEmptyBin(false, false), {
      action: 'Empty the Trash after confirming',
      keys: ['Mod+Shift+Delete'],
    });
    assert.deepStrictEqual(commanderEmptyBin(true, false), {
      action: 'Empty the Trash after confirming',
      keys: ['Mod+Shift+Delete', 'Mod+Shift+Backspace'],
    });
  });
});

function commanderEmptyBin(
  mac: boolean,
  windows: boolean,
): { readonly action: string; readonly keys: string[] } | undefined {
  const commander = shortcutEntriesFor('Ctrl+Í', mac, windows).find(
    (each) => each.id === 'commander',
  );
  const found = commander?.groups
    .flatMap((group) => group.bindings)
    .find((binding) => 'Mod+Shift+Delete' in binding.keys);
  return found === undefined
    ? undefined
    : { action: found.action, keys: Object.keys(found.keys) };
}

function commanderDeleteAction(windows: boolean): string | undefined {
  const commander = shortcutEntriesFor('Ctrl+Í', false, windows).find(
    (each) => each.id === 'commander',
  );
  return commander?.groups
    .flatMap((group) => group.bindings)
    .find((binding) => 'Delete' in binding.keys)?.action;
}

function terminalPasteKeys(mac: boolean): string[] {
  const terminal = shortcutEntriesFor('Ctrl+Í', mac).find(
    (each) => each.id === 'terminal',
  );
  const paste = terminal?.groups
    .flatMap((group) => group.bindings)
    .find((binding) => binding.action === terminalKeymap.paste.action);
  return Object.keys(paste?.keys ?? {});
}
