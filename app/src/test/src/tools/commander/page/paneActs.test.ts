import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { actOnPane } from '../../../../../tools/commander/page/paneActs';
import { shown, withFiles } from './storeFixtures';

const host = {
  query: '',
  copyItems: () => undefined,
  openMenu: () => undefined,
  openFilter: () => undefined,
  focusFilter: () => undefined,
};

suite('What a key does to a side', () => {
  test('asks to delete to the bin or for good as the key said, so F8 never deletes for good', () => {
    const { store } = shown();
    for (const permanently of [false, true]) {
      actOnPane(
        { kind: 'delete', names: ['a.txt'], permanently },
        'left',
        store.getState(),
        host,
      );
      assert.strictEqual(store.getState().deleting?.permanently, permanently);
      store.getState().cancelDelete();
    }
  });

  test('inverts the marks by marking the files not marked and unmarking those marked', () => {
    const { store } = shown();
    store
      .getState()
      .receive(
        withFiles(
          store.getState().view.panes.left?.folder ?? '',
          'a.txt',
          'b.txt',
        ),
      );
    store.getState().mark('left', ['b.txt'], true);
    actOnPane(
      { kind: 'invertMarks', marking: ['a.txt'], unmarking: ['b.txt'] },
      'left',
      store.getState(),
      host,
    );
    assert.deepStrictEqual(
      [...(store.getState().view.panes.left?.marked ?? [])],
      ['a.txt'],
    );
  });
});
