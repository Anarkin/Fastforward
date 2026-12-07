import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { board, canvas, file, node, tab } from './canvasToolFixtures';

suite('Canvas tool reloads and rejected placement edits', () => {
  test('marks external disk reloads with reloaded: true', async () => {
    const files = { [file]: JSON.stringify({ nodes: [node] }) };
    const { tool, page, changed } = canvas(files);
    await tool.show(page, tab);
    files[file] = JSON.stringify({ nodes: [{ ...node, text: 'Disk' }] });

    await changed(file);

    const latest = board(page);
    assert.strictEqual(latest.reloaded, true);
    assert.deepStrictEqual(latest.board?.nodes[0], { ...node, text: 'Disk' });
  });

  test('posts the authoritative board back when a well-formed place or reroute edit is rejected or a no-op', async () => {
    const files = { [file]: JSON.stringify({ nodes: [node], edges: [] }) };
    const { tool, page } = canvas(files);
    await tool.show(page, tab);
    const before = page.messages.filter((each) => each.type === 'board').length;

    await tool.receive(page, {
      type: 'edit',
      tab: '7',
      edit: { kind: 'place', boxes: [node] },
    });
    await tool.receive(page, {
      type: 'edit',
      tab: '7',
      edit: {
        kind: 'reroute',
        edge: 'missing',
        end: 'to',
        node: 'a',
        side: 'left',
      },
    });

    const after = page.messages.filter((each) => each.type === 'board').length;
    assert.strictEqual(after, before + 2);
    assert.strictEqual(tool.unsaved(tab), false);
  });
});
