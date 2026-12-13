import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { pageViews } from '../../../../../shell/page/toolViews';
import type { ToHost } from '../../../../../shell/shared/protocol';
import { createCanvasStore } from '../../../../../tools/canvas/page/store';
import {
  boardShown,
  errorShown,
  findShown,
  unsavedShown,
} from '../../../../../tools/canvas/page/state';
import { plainSearch } from '../../../../../lib/shared/searchOptions';
import type { CanvasToHost } from '../../../../../tools/canvas/shared/protocol';

function keepingViews() {
  const kept: ToHost[] = [];
  const posted: CanvasToHost[] = [];
  const page = pageViews((message) => kept.push(message));
  const store = createCanvasStore(
    (message) => posted.push(message),
    {},
    page.views,
  );
  page.views.onRelease(store.getState().releaseTab);
  return {
    store,
    posted,
    hand: page.handed,
    release: (tab: string) => {
      page.release(tab);
      const released = kept.at(-1);
      return released?.type === 'released' ? released.view : undefined;
    },
  };
}

const show = (tab: string) =>
  ({ type: 'show', tab, file: `/boards/${tab}.canvas` }) as const;

suite('Canvas store keeping its tabs', () => {
  test('brings a canvas tab back where it was moved to, and lets go of it once released', () => {
    const left = keepingViews();
    left.store.getState().receive(show('7'));
    left.store.getState().receive({
      type: 'board',
      tab: '7',
      file: '/boards/7.canvas',
      board: { nodes: [], edges: [] },
    });
    left.store.getState().receive({
      type: 'files',
      tab: '7',
      files: { 'a.md': { path: '/boards/a.md', text: 'hi' } },
    });
    left.store.getState().pan('7', { column: -12, row: 4 });
    left.store.getState().receive(show('8'));
    const sent = left.release('7') ?? '';
    assert.strictEqual(left.store.getState().originOf('7'), undefined);
    assert.strictEqual(left.store.getState().tabs.has('7'), false);

    const back = keepingViews();
    back.hand('7', sent);
    back.store.getState().receive(show('7'));
    assert.deepStrictEqual(back.store.getState().originOf('7'), {
      column: -12,
      row: 4,
    });
  });

  test('brings back where each box of a canvas tab was scrolled, and where the box typed in was, once the tab is moved or its page reloads', () => {
    const left = keepingViews();
    left.store.getState().receive(show('7'));
    left.store.getState().receive({
      type: 'board',
      tab: '7',
      file: '/boards/7.canvas',
      board: {
        nodes: [
          {
            id: 'a',
            type: 'text',
            text: 'a',
            x: 0,
            y: 0,
            width: 70,
            height: 54,
          },
          {
            id: 'b',
            type: 'text',
            text: 'b',
            x: 0,
            y: 90,
            width: 70,
            height: 54,
          },
        ],
        edges: [],
      },
    });
    left.store.getState().scrollNode('7', 'a', 5);
    left.store.getState().startTyping('7', 'b', { anchor: 0, head: 0 });
    left.store.getState().scrollTyped('7', 2, true);
    left.store.getState().receive(show('8'));
    const sent = left.release('7') ?? '';
    const back = keepingViews();
    back.hand('7', sent);
    back.store.getState().receive(show('7'));
    back.store.getState().receive({
      type: 'board',
      tab: '7',
      file: '/boards/7.canvas',
      board: {
        nodes: [
          {
            id: 'a',
            type: 'text',
            text: 'a',
            x: 0,
            y: 0,
            width: 70,
            height: 54,
          },
          {
            id: 'b',
            type: 'text',
            text: 'b',
            x: 0,
            y: 90,
            width: 70,
            height: 54,
          },
        ],
        edges: [],
      },
    });
    assert.strictEqual(back.store.getState().scrollsOf('7').get('a'), 5);
    assert.deepStrictEqual(
      [
        back.store.getState().typingOf('7')?.scroll,
        back.store.getState().typingOf('7')?.scrollFree,
      ],
      [2, true],
    );
  });

  test('brings back the color a canvas tab was asking for, with what was typed into it, once the tab is moved, and colors what it was asked for once answered', () => {
    const left = keepingViews();
    left.store.getState().receive(show('7'));
    left.store.getState().askColor('7', { nodes: ['a'], edges: ['e'] });
    left.store.getState().keepColorTyped('7', { value: '#12' });
    left.store.getState().receive(show('8'));
    const sent = left.release('7') ?? '';

    const back = keepingViews();
    back.hand('7', sent);
    back.store.getState().receive(show('7'));
    assert.deepStrictEqual(back.store.getState().tabs.get('7')?.coloring, {
      nodes: ['a'],
      edges: ['e'],
      typed: { value: '#12' },
    });
    back.store.getState().answerColor('7', '#123456');
    assert.deepStrictEqual(back.posted.at(-1), {
      type: 'edit',
      tab: '7',
      edit: { kind: 'color', nodes: ['a'], edges: ['e'], color: '#123456' },
    });
    assert.strictEqual(
      back.store.getState().tabs.get('7')?.coloring,
      undefined,
    );
    back.store.getState().askColor('7', { nodes: ['a'], edges: [] });
    const posts = back.posted.length;
    back.store.getState().answerColor('7', undefined);
    assert.strictEqual(back.posted.length, posts);
    assert.strictEqual(
      back.store.getState().tabs.get('7')?.coloring,
      undefined,
    );
  });

  test('brings back the find bar of a canvas tab, what it sought and the match it was on, once the tab is moved or its page reloads, a tab never searched showing none', () => {
    const left = keepingViews();
    left.store.getState().receive(show('7'));
    const search = { query: 'plan', options: { ...plainSearch, regex: true } };
    left.store.getState().keepFind('7', { finding: true, search });
    left.store.getState().keepFind('7', { current: 2 });
    left.store.getState().receive(show('8'));
    assert.strictEqual(findShown(left.store.getState()).finding, false);
    const sent = left.release('7') ?? '';
    const back = keepingViews();
    back.hand('7', sent);
    back.store.getState().receive(show('7'));
    assert.deepStrictEqual(findShown(back.store.getState()), {
      finding: true,
      search,
      current: 2,
    });
  });

  test('brings a canvas tab back on whole cells though it was kept between them, as a canvas rests on whole cells alone', () => {
    const back = keepingViews();
    back.hand('7', JSON.stringify({ origin: { column: 88.6, row: -3.2 } }));
    back.store.getState().receive(show('7'));
    assert.deepStrictEqual(back.store.getState().originOf('7'), {
      column: 89,
      row: -3,
    });
  });

  test('bounds cached web link titles in page state so the map cannot grow without limit', () => {
    const { store } = keepingViews();
    const titles: Record<string, string> = {};
    for (let index = 0; index < 600; index++) {
      titles[`https://example.com/${index}`] = `Page ${index}`;
    }
    store.getState().receive({ type: 'titles', titles });
    assert.ok(store.getState().titles.size <= 500);
    assert.strictEqual(
      store.getState().titles.get('https://example.com/599'),
      'Page 599',
    );
  });

  test('replaces a loaded board with its error message and clears active selection and typing when an error board arrives', () => {
    const { store } = keepingViews();
    store.getState().receive(show('7'));
    store.getState().receive({
      type: 'board',
      tab: '7',
      file: '/boards/7.canvas',
      board: {
        nodes: [
          {
            id: 'a',
            type: 'text',
            text: 'hello',
            x: 0,
            y: 0,
            width: 70,
            height: 54,
          },
        ],
        edges: [],
      },
    });
    store.getState().select('7', ['a']);
    store.getState().startTyping('7', 'a', { anchor: 0, head: 0 });

    store.getState().receive({
      type: 'board',
      tab: '7',
      file: '/boards/7.canvas',
      error: 'Could not read board',
    });

    assert.strictEqual(boardShown(store.getState()), undefined);
    assert.strictEqual(errorShown(store.getState()), 'Could not read board');
    assert.deepStrictEqual(store.getState().selectedOf('7'), []);
    assert.strictEqual(store.getState().typingOf('7'), undefined);
  });

  test('marks the canvas shown unsaved while it has changes or its file is not made yet, as the tab does', () => {
    const { store } = keepingViews();
    const board = { nodes: [], edges: [] };
    const file = '/boards/7.canvas';
    store.getState().receive(show('7'));
    store.getState().receive({ type: 'board', tab: '7', file, board });
    assert.strictEqual(unsavedShown(store.getState()), false);
    store
      .getState()
      .receive({ type: 'board', tab: '7', file, board, newFile: true });
    assert.strictEqual(unsavedShown(store.getState()), true);
    store
      .getState()
      .receive({ type: 'board', tab: '7', file, board, changed: true });
    assert.strictEqual(unsavedShown(store.getState()), true);
  });

  test('hides the grid by default, follows settings from the host and posts showGrid when toggled', () => {
    const { store, posted } = keepingViews();
    assert.strictEqual(store.getState().showGrid, false);

    store.getState().toggleGrid();
    assert.strictEqual(store.getState().showGrid, true);
    assert.deepStrictEqual(posted.at(-1), { type: 'showGrid', shown: true });

    store.getState().receive({ type: 'settings', showGrid: false });
    assert.strictEqual(store.getState().showGrid, false);

    store.getState().receive({ type: 'settings', showGrid: true });
    assert.strictEqual(store.getState().showGrid, true);

    store.getState().toggleGrid();
    assert.strictEqual(store.getState().showGrid, false);
    assert.deepStrictEqual(posted.at(-1), { type: 'showGrid', shown: false });

    store.getState().receive(show('7'));
    store.getState().place('text');
    assert.strictEqual(store.getState().placing, 'text');
    store.getState().receive(show('8'));
    assert.strictEqual(store.getState().placing, undefined);
    store.getState().place('group');
    store.getState().receive({ type: 'closed', tab: '8' });
    assert.strictEqual(store.getState().placing, undefined);
  });
});
