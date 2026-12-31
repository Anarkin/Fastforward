import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { pageViews } from '../../../../../shell/page/toolViews';
import type { ToHost } from '../../../../../shell/shared/protocol';
import { createCanvasStore } from '../../../../../tools/canvas/page/store';
import type { Board } from '../../../../../tools/canvas/shared/board';
import type { CanvasToHost } from '../../../../../tools/canvas/shared/protocol';

const board = (text: string, more: Board['nodes'] = []): Board => ({
  nodes: [
    { id: 'note', type: 'text', text, x: 0, y: 0, width: 70, height: 54 },
    ...more,
  ],
  edges: [],
});

const shown = (tab: string, text: string, made?: string) =>
  ({
    type: 'board',
    tab,
    file: '/boards/plan.canvas',
    board: board(text, [
      {
        id: 'made',
        type: 'text',
        text: '',
        x: 0,
        y: 90,
        width: 70,
        height: 54,
      },
    ]),
    ...(made === undefined ? {} : { made }),
  }) as const;

function opened(showing = true) {
  const posted: CanvasToHost[] = [];
  const kept: ToHost[] = [];
  const page = pageViews((message) => kept.push(message));
  const store = createCanvasStore(
    (message) => posted.push(message),
    {},
    page.views,
  );
  page.views.onRelease(store.getState().releaseTab);
  if (showing) {
    store
      .getState()
      .receive({ type: 'show', tab: '7', file: '/boards/plan.canvas' });
  }
  return { store, posted, kept, page };
}

const nodeAt = (id: string, x: number) =>
  ({ id, type: 'text', text: '', x, y: 0, width: 70, height: 54 }) as const;

const multiBoard = (groupLabel: string, edgeLabel: string): Board => ({
  nodes: [
    {
      id: 'g1',
      type: 'group',
      label: groupLabel,
      x: 0,
      y: 0,
      width: 200,
      height: 120,
    },
    nodeAt('a', 10),
    nodeAt('b', 110),
  ],
  edges: [{ id: 'e1', fromNode: 'a', toNode: 'b', label: edgeLabel }],
});

suite('Canvas store typing', () => {
  test('keeps where the rows of a node typed in are scrolled to as its caret moves, until they are scrolled anew, posting nothing for it', () => {
    const { store, posted } = opened();
    store.getState().receive(shown('7', 'Plan'));
    store.getState().startTyping('7', 'note', { anchor: 0, head: 0 });
    store.getState().scrollTyped('7', 3);
    store.getState().typed('7', { text: 'Plan', anchor: 1, head: 1 });
    assert.strictEqual(store.getState().typingOf('7')?.scroll, 3);
    store.getState().scrollTyped('7', 1);
    assert.strictEqual(store.getState().typingOf('7')?.scroll, 1);
    assert.deepStrictEqual(posted, []);
  });

  test('keeps where the wheel scrolled a node not typed in, starts typing in it from there without moving its rows, and keeps where its typing left them once it stops', () => {
    const { store } = opened();
    store.getState().receive(shown('7', 'Plan'));
    store.getState().scrollNode('7', 'note', 4);
    assert.strictEqual(store.getState().scrollsOf('7').get('note'), 4);
    store.getState().startTyping('7', 'note', { anchor: 0, head: 0 });
    assert.deepStrictEqual(
      [
        store.getState().typingOf('7')?.scroll,
        store.getState().typingOf('7')?.scrollFree,
      ],
      [4, true],
    );
    store.getState().scrollTyped('7', 2);
    store.getState().stopTyping('7');
    assert.strictEqual(store.getState().scrollsOf('7').get('note'), 2);
    assert.strictEqual(store.getState().scrollsOf('8').size, 0);
  });

  test('lets the wheel scroll the rows away from the caret until the caret moves, which brings them back to it', () => {
    const { store } = opened();
    store.getState().receive(shown('7', 'Plan'));
    store.getState().startTyping('7', 'note', { anchor: 0, head: 0 });
    store.getState().scrollTyped('7', 2, true);
    assert.strictEqual(store.getState().typingOf('7')?.scrollFree, true);
    store.getState().typed('7', { text: 'Plan', anchor: 1, head: 1 });
    assert.strictEqual(store.getState().typingOf('7')?.scrollFree, undefined);
    assert.strictEqual(store.getState().typingOf('7')?.scroll, 2);
  });

  test('types into a text node where asked, selecting it, and posts a change of its text under the number of the typing, but no move of the caret', () => {
    const { store, posted } = opened();
    store.getState().receive(shown('7', 'Plan'));
    store.getState().startTyping('7', 'note', { anchor: 2, head: 2 });
    const typing = store.getState().typingOf('7');
    assert.deepStrictEqual(
      typing && { text: typing.text, anchor: typing.anchor, head: typing.head },
      { text: 'Plan', anchor: 2, head: 2 },
    );
    assert.deepStrictEqual(store.getState().selectedOf('7'), ['note']);
    store.getState().typed('7', { text: 'Plan', anchor: 0, head: 4 });
    assert.deepStrictEqual(posted, []);
    store.getState().typed('7', { text: 'PlXan', anchor: 3, head: 3 });
    assert.deepStrictEqual(posted, [
      {
        type: 'edit',
        tab: '7',
        edit: {
          kind: 'text',
          id: 'note',
          text: 'PlXan',
          session: typing?.session,
        },
      },
    ]);
  });

  test('types the label of an edge where asked, from the label it has or from none, selecting the edge, and posts its changes as the text of a node', () => {
    const { store, posted } = opened();
    store.getState().receive({
      type: 'board',
      tab: '7',
      file: '/boards/plan.canvas',
      board: {
        nodes: [nodeAt('a', 0), nodeAt('b', 140)],
        edges: [
          { id: 'named', fromNode: 'a', toNode: 'b', label: 'uses' },
          { id: 'bare', fromNode: 'b', toNode: 'a' },
        ],
      },
    });
    const typedNow = () => {
      const typing = store.getState().typingOf('7');
      return typing && [typing.id, typing.text, typing.anchor, typing.head];
    };
    store.getState().startTyping('7', 'named');
    assert.deepStrictEqual(typedNow(), ['named', 'uses', 4, 4]);
    assert.deepStrictEqual(store.getState().selectedOf('7'), ['named']);
    store.getState().startTyping('7', 'bare');
    assert.deepStrictEqual(typedNow(), ['bare', '', 0, 0]);
    store.getState().typed('7', { text: 'x', anchor: 1, head: 1 });
    assert.deepStrictEqual(
      posted.map((each) => each.type === 'edit' && each.edit),
      [
        {
          kind: 'text',
          id: 'bare',
          text: 'x',
          session: store.getState().typingOf('7')?.session,
        },
      ],
    );
  });

  test('keeps the text typed while the boards of the changes posted come back behind it, types into a text node once made, and stops once its node is gone', () => {
    const { store } = opened();
    store.getState().receive(shown('7', 'Plan'));
    store.getState().startTyping('7', 'note');
    store.getState().typed('7', { text: 'Plans', anchor: 5, head: 5 });
    store.getState().receive(shown('7', 'Plan'));
    assert.strictEqual(store.getState().typingOf('7')?.text, 'Plans');
    store.getState().receive(shown('7', 'Plans', 'made'));
    assert.strictEqual(store.getState().typingOf('7')?.id, 'made');
    store.getState().receive({
      type: 'board',
      tab: '7',
      file: '/boards/plan.canvas',
      board: board('Plans'),
    });
    assert.strictEqual(store.getState().typingOf('7'), undefined);
  });

  test('brings typing back where it was in a tab moved to another window, once its board comes', () => {
    const left = opened();
    left.store.getState().receive(shown('7', 'Plan'));
    left.store.getState().startTyping('7', 'note', { anchor: 1, head: 1 });
    left.store
      .getState()
      .receive({ type: 'show', tab: '8', file: '/b.canvas' });
    left.page.release('7');
    const released = left.kept.at(-1);
    assert.ok(released?.type === 'released');

    const right = opened(false);
    right.page.handed('7', released.view);
    right.store
      .getState()
      .receive({ type: 'show', tab: '7', file: '/boards/plan.canvas' });
    assert.strictEqual(right.store.getState().typingOf('7'), undefined);
    right.store.getState().receive(shown('7', 'Plan'));
    const back = right.store.getState().typingOf('7');
    assert.deepStrictEqual(
      back && { id: back.id, text: back.text, head: back.head },
      { id: 'note', text: 'Plan', head: 1 },
    );
  });

  test('closes active typing when an external board reload changes that node text, while keeping typing open if only another node changed', () => {
    const { store, posted } = opened();
    store.getState().receive(shown('7', 'Plan'));
    store.getState().startTyping('7', 'note');

    store.getState().receive({
      type: 'board',
      tab: '7',
      file: '/boards/plan.canvas',
      board: board('Plan', [
        {
          id: 'made',
          type: 'text',
          text: 'Other changed',
          x: 0,
          y: 90,
          width: 70,
          height: 54,
        },
      ]),
      reloaded: true,
    });
    assert.strictEqual(store.getState().typingOf('7')?.text, 'Plan');

    store.getState().receive({
      type: 'board',
      tab: '7',
      file: '/boards/plan.canvas',
      board: board('Updated on disk'),
      reloaded: true,
    });
    assert.strictEqual(store.getState().typingOf('7'), undefined);

    store.getState().typed('7', { text: 'PlanX', anchor: 5, head: 5 });
    assert.deepStrictEqual(posted, []);

    store.getState().startTyping('7', 'note');
    store.getState().receive(shown('7', 'Reloaded on return'));
    assert.strictEqual(store.getState().typingOf('7'), undefined);
  });

  test('keeps active typing open on fast type-then-backspace before the first edit reply returns', () => {
    const { store } = opened();
    store.getState().receive(shown('7', 'Plan'));
    store.getState().startTyping('7', 'note');
    store.getState().typed('7', { text: 'Planx', anchor: 5, head: 5 });
    store.getState().typed('7', { text: 'Plan', anchor: 4, head: 4 });

    store.getState().receive(shown('7', 'Planx'));
    assert.strictEqual(store.getState().typingOf('7')?.text, 'Plan');

    store.getState().receive(shown('7', 'Plan'));
    assert.strictEqual(store.getState().typingOf('7')?.text, 'Plan');
  });

  test('snaps interior CRLF carets cleanly and keeps typing open when editing a CRLF node whose echoed board is normalized to LF', () => {
    const { store, posted } = opened();
    store.getState().receive(shown('7', 'first\r\nsecond'));
    store.getState().startTyping('7', 'note', { anchor: 6, head: 6 });
    const started = store.getState().typingOf('7');
    assert.deepStrictEqual(
      started && {
        text: started.text,
        anchor: started.anchor,
        head: started.head,
      },
      { text: 'first\r\nsecond', anchor: 5, head: 5 },
    );

    store.getState().typed('7', {
      text: 'first\r\nsecond!',
      anchor: 14,
      head: 14,
    });
    const afterType = store.getState().typingOf('7');
    assert.deepStrictEqual(
      afterType && {
        text: afterType.text,
        anchor: afterType.anchor,
        head: afterType.head,
      },
      { text: 'first\nsecond!', anchor: 13, head: 13 },
    );
    assert.deepStrictEqual(posted.at(-1), {
      type: 'edit',
      tab: '7',
      edit: {
        kind: 'text',
        id: 'note',
        text: 'first\nsecond!',
        session: started?.session,
      },
    });

    store.getState().receive(shown('7', 'first\nsecond!'));
    assert.strictEqual(store.getState().typingOf('7')?.text, 'first\nsecond!');

    const postedBeforeStaleMove = posted.length;
    store.getState().typed('7', {
      text: 'first\r\nsecond!',
      anchor: 7,
      head: 7,
    });
    assert.strictEqual(posted.length, postedBeforeStaleMove);
    assert.deepStrictEqual(
      store.getState().typingOf('7') && {
        text: store.getState().typingOf('7')?.text,
        anchor: store.getState().typingOf('7')?.anchor,
        head: store.getState().typingOf('7')?.head,
      },
      { text: 'first\nsecond!', anchor: 6, head: 6 },
    );
  });

  test('resyncs matching rejectedText sessions with clamped caret while preserving newer pending edits and other typing sessions', () => {
    const { store } = opened();
    store.getState().receive(shown('7', 'Plan'));
    store.getState().startTyping('7', 'note');
    const firstSession = store.getState().typingOf('7')?.session ?? 0;
    store.getState().typed('7', {
      text: 'Plan too big',
      anchor: 12,
      head: 12,
      goalColumn: 9,
      assoc: -1,
    });
    assert.strictEqual(store.getState().typingOf('7')?.text, 'Plan too big');

    store.getState().receive({
      ...shown('7', 'Plan'),
      rejectedText: { id: 'note', session: firstSession },
    });
    const resynced = store.getState().typingOf('7');
    assert.deepStrictEqual(
      resynced && {
        id: resynced.id,
        text: resynced.text,
        anchor: resynced.anchor,
        head: resynced.head,
        goalColumn: resynced.goalColumn,
        assoc: resynced.assoc,
      },
      {
        id: 'note',
        text: 'Plan',
        anchor: 4,
        head: 4,
        goalColumn: undefined,
        assoc: undefined,
      },
    );

    store.getState().typed('7', { text: 'Plan invalid', anchor: 12, head: 12 });
    store.getState().typed('7', { text: 'Plan ok', anchor: 7, head: 7 });
    store.getState().receive({
      ...shown('7', 'Plan'),
      rejectedText: { id: 'note', session: firstSession },
    });
    assert.strictEqual(store.getState().typingOf('7')?.text, 'Plan ok');
    store.getState().receive(shown('7', 'Plan ok'));
    assert.strictEqual(store.getState().typingOf('7')?.text, 'Plan ok');

    store
      .getState()
      .typed('7', { text: 'Plan rejected', anchor: 13, head: 13 });
    store.getState().startTyping('7', 'made');
    store.getState().typed('7', { text: 'Other', anchor: 5, head: 5 });
    store.getState().receive({
      ...shown('7', 'Plan ok'),
      rejectedText: { id: 'note', session: firstSession },
    });
    assert.strictEqual(store.getState().typingOf('7')?.id, 'made');
    assert.strictEqual(store.getState().typingOf('7')?.text, 'Other');

    store.getState().receive({
      type: 'board',
      tab: '7',
      file: '/boards/plan.canvas',
      board: board('Plan ok', [
        {
          id: 'made',
          type: 'text',
          text: 'Other',
          x: 0,
          y: 90,
          width: 70,
          height: 54,
        },
      ]),
    });
    assert.strictEqual(store.getState().typingOf('7')?.id, 'made');
    assert.strictEqual(store.getState().typingOf('7')?.text, 'Other');

    store.getState().receive(shown('7', 'Changed elsewhere'));
    assert.strictEqual(store.getState().typingOf('7'), undefined);
  });

  test('normalizes multiline group and edge labels when typing so caret stays visible and Backspace stays in sync with main', () => {
    const { store, posted } = opened();
    store.getState().receive({
      type: 'board',
      tab: '7',
      file: '/boards/plan.canvas',
      board: multiBoard('hello\nworld', 'first\nsecond'),
    });

    store.getState().startTyping('7', 'g1');
    const groupTyping = store.getState().typingOf('7');
    assert.strictEqual(groupTyping?.text, 'hello world');
    assert.strictEqual(groupTyping?.head, 'hello world'.length);
    assert.deepStrictEqual(posted, []);

    store.getState().typed('7', { text: 'hello\nworl', anchor: 10, head: 10 });
    assert.strictEqual(store.getState().typingOf('7')?.text, 'hello worl');
    assert.deepStrictEqual(posted, [
      {
        type: 'edit',
        tab: '7',
        edit: {
          kind: 'text',
          id: 'g1',
          text: 'hello worl',
          session: groupTyping?.session,
        },
      },
    ]);
    store.getState().receive({
      type: 'board',
      tab: '7',
      file: '/boards/plan.canvas',
      board: multiBoard('hello worl', 'first\nsecond'),
    });
    assert.strictEqual(store.getState().typingOf('7')?.id, 'g1');
    assert.strictEqual(store.getState().typingOf('7')?.text, 'hello worl');

    store.getState().startTyping('7', 'e1');
    const edgeTyping = store.getState().typingOf('7');
    assert.strictEqual(edgeTyping?.text, 'first second');
    store
      .getState()
      .typed('7', { text: 'first\r\nsecon', anchor: 11, head: 11 });
    assert.strictEqual(store.getState().typingOf('7')?.text, 'first secon');
    assert.strictEqual(store.getState().typingOf('7')?.anchor, 10);
    assert.strictEqual(store.getState().typingOf('7')?.head, 10);
    store.getState().receive({
      type: 'board',
      tab: '7',
      file: '/boards/plan.canvas',
      board: multiBoard('hello worl', 'first secon'),
    });
    assert.strictEqual(store.getState().typingOf('7')?.id, 'e1');
  });
});
