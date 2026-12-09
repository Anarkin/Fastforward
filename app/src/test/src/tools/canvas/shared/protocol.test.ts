import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  boardEditDecoder,
  canvasToHostDecoder,
  isHexColor,
  isPresetColor,
  mostBoardItems,
} from '../../../../../tools/canvas/shared/protocol';

suite('Canvas protocol helpers and decoders', () => {
  test('validates 3-digit and 6-digit hex colors and preset color numbers', () => {
    assert.strictEqual(isHexColor('#abc'), true);
    assert.strictEqual(isHexColor('#0f8A9c'), true);
    assert.strictEqual(isHexColor('#ab'), false);
    assert.strictEqual(isHexColor('#abcd'), false);
    assert.strictEqual(isHexColor('#gggggg'), false);
    assert.strictEqual(isHexColor('123456'), false);

    for (const preset of ['1', '2', '3', '4', '5', '6']) {
      assert.strictEqual(isPresetColor(preset), true);
    }
    for (const invalid of ['0', '7', '12', '#1', '']) {
      assert.strictEqual(isPresetColor(invalid), false);
    }
  });

  test('decodes board edits while expanding 3-digit hex colors and normalizing line endings', () => {
    assert.deepStrictEqual(
      boardEditDecoder.decode({
        kind: 'color',
        nodes: ['a'],
        edges: ['e1'],
        color: '#a3F',
      }),
      {
        kind: 'color',
        nodes: ['a'],
        edges: ['e1'],
        color: '#aa33FF',
      },
    );
    assert.deepStrictEqual(
      boardEditDecoder.decode({
        kind: 'color',
        nodes: ['a'],
        edges: [],
        color: '3',
      }),
      {
        kind: 'color',
        nodes: ['a'],
        edges: [],
        color: '3',
      },
    );
    assert.deepStrictEqual(
      boardEditDecoder.decode({
        kind: 'color',
        nodes: ['a'],
        edges: [],
      }),
      {
        kind: 'color',
        nodes: ['a'],
        edges: [],
      },
    );
    assert.strictEqual(
      boardEditDecoder.decode({
        kind: 'color',
        nodes: ['a'],
        edges: [],
        color: '#12345',
      }),
      undefined,
    );
    assert.deepStrictEqual(
      boardEditDecoder.decode({
        kind: 'text',
        id: 'n1',
        text: 'one\r\ntwo\rthree\n',
        session: 2,
      }),
      {
        kind: 'text',
        id: 'n1',
        text: 'one\ntwo\nthree\n',
        session: 2,
      },
    );
    assert.deepStrictEqual(
      boardEditDecoder.decode({
        kind: 'place',
        boxes: [{ id: 'n1', x: -10, y: 20, width: 100, height: 50 }],
      }),
      {
        kind: 'place',
        boxes: [{ id: 'n1', x: -10, y: 20, width: 100, height: 50 }],
      },
    );
    assert.strictEqual(
      boardEditDecoder.decode({
        kind: 'place',
        boxes: [{ id: 'n1', x: 0, y: 0, width: 0, height: 50 }],
      }),
      undefined,
    );
    assert.strictEqual(
      boardEditDecoder.decode({
        kind: 'delete',
        nodes: [''],
        edges: [],
      }),
      undefined,
    );
  });

  test('decodes canvas-to-host messages and rejects malformed or oversized payloads', () => {
    const editMessage = {
      type: 'edit',
      tab: 't1',
      edit: {
        kind: 'connect',
        fromNode: 'a',
        fromSide: 'right',
        toNode: 'b',
        toSide: 'left',
      },
    };
    assert.deepStrictEqual(
      canvasToHostDecoder.decode(editMessage),
      editMessage,
    );
    assert.deepStrictEqual(
      canvasToHostDecoder.decode({
        type: 'placeFiles',
        tab: 't1',
        files: ['/tmp/a.md'],
        box: { x: 1, y: 2, width: 30, height: 40 },
      }),
      {
        type: 'placeFiles',
        tab: 't1',
        files: ['/tmp/a.md'],
        box: { x: 1, y: 2, width: 30, height: 40 },
      },
    );
    assert.deepStrictEqual(
      canvasToHostDecoder.decode({ type: 'undo', tab: 't1' }),
      { type: 'undo', tab: 't1' },
    );
    assert.deepStrictEqual(
      canvasToHostDecoder.decode({ type: 'redo', tab: 't1' }),
      { type: 'redo', tab: 't1' },
    );
    assert.deepStrictEqual(
      canvasToHostDecoder.decode({ type: 'save', tab: 't1' }),
      { type: 'save', tab: 't1' },
    );
    assert.deepStrictEqual(
      canvasToHostDecoder.decode({
        type: 'save',
        tab: 't1',
        overwriteChanged: true,
      }),
      { type: 'save', tab: 't1', overwriteChanged: true },
    );
    assert.strictEqual(
      canvasToHostDecoder.decode({
        type: 'save',
        tab: 't1',
        overwriteChanged: 'yes',
      }),
      undefined,
    );
    assert.deepStrictEqual(
      canvasToHostDecoder.decode({ type: 'reload', tab: 't1' }),
      { type: 'reload', tab: 't1' },
    );
    assert.deepStrictEqual(
      canvasToHostDecoder.decode({ type: 'showGrid', shown: false }),
      { type: 'showGrid', shown: false },
    );
    assert.deepStrictEqual(
      canvasToHostDecoder.decode({ type: 'showGrid', shown: true }),
      { type: 'showGrid', shown: true },
    );
    assert.strictEqual(
      canvasToHostDecoder.decode({ type: 'showGrid', shown: 'no' }),
      undefined,
    );
    assert.strictEqual(
      canvasToHostDecoder.decode({
        type: 'placeFiles',
        tab: 't1',
        files: Array.from({ length: mostBoardItems + 1 }, () => 'a'),
        box: { x: 1, y: 2, width: 30, height: 40 },
      }),
      undefined,
    );
    assert.strictEqual(
      canvasToHostDecoder.decode({
        type: 'edit',
        tab: 't1',
        edit: { kind: 'order', nodes: ['a'], to: 'middle' },
      }),
      undefined,
    );
  });
});
