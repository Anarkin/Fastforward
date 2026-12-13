import * as assert from 'node:assert';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import {
  sameTab,
  savedTabOf,
  showsSame,
  type SavedTab,
} from '../../../../shell/main/savedTabs';

const notes = path.resolve('work', 'notes.txt');
const version = { rev: 'a'.repeat(40), file: notes };

suite('Saved tabs', () => {
  test('takes a tab to show what is asked for when its tool, its file, its version and the files it compares are those asked for, so a tab of a version is never the tab of its file, and a tab of no file and no files compared is never the one asked for but that of the settings, of which one is enough', () => {
    const tabs: readonly SavedTab[] = [
      { id: '1', tool: 'viewer', root: notes, version },
      { id: '2', tool: 'viewer', root: notes },
      { id: '3', tool: 'editor', root: notes },
      {
        id: '4',
        tool: 'diff',
        compare: { old: notes, new: notes, oldVersion: version },
      },
      { id: '5', tool: 'terminal' },
      { id: '6', tool: 'settings', pinned: true },
    ];
    const found = (wanted: Omit<SavedTab, 'id'>) =>
      tabs.filter((tab) => showsSame(tab, wanted)).map((tab) => tab.id);
    assert.deepStrictEqual(
      [
        found({ tool: 'viewer', root: notes }),
        found({ tool: 'viewer', root: notes, version }),
        found({ tool: 'editor', root: path.join(notes, '..', 'notes.txt') }),
        found({
          tool: 'diff',
          compare: { old: notes, new: notes, oldVersion: version },
        }),
        found({ tool: 'diff', compare: { old: notes, new: notes } }),
        found({ tool: 'terminal' }),
        found({ tool: 'settings' }),
      ],
      [['2'], ['1'], ['3'], ['4'], [], [], ['6']],
    );
  });

  test('reuses a pinned tab that shows the same file, while distinguishing pinned from unpinned when saving and rejecting invalid pinned flags', () => {
    const pinned: SavedTab = {
      id: '1',
      tool: 'editor',
      root: notes,
      pinned: true,
    };
    const unpinned: SavedTab = { id: '1', tool: 'editor', root: notes };
    assert.strictEqual(
      showsSame(pinned, { tool: 'editor', root: notes }),
      true,
    );
    assert.strictEqual(sameTab(pinned, unpinned), false);
    assert.strictEqual(sameTab(pinned, { ...pinned }), true);
    assert.deepStrictEqual(savedTabOf(pinned), pinned);
    assert.strictEqual(
      savedTabOf({ id: '1', tool: 'editor', root: notes, pinned: false }),
      undefined,
    );
  });
});
