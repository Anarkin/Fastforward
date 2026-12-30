import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  backgroundTools,
  confirmsClose,
  folderTools,
  toolOrder,
  tools,
} from '../../../../shell/shared/tools';

suite('Tools', () => {
  test('orders the tools once for every list of them, the shortcuts, the + menu, the path menu, the settings and the docs: the background tools Awake and Capture, then Terminal, Commander and Git, which open a folder, then the tools that open files, and the Settings last', () => {
    assert.deepStrictEqual(folderTools, ['terminal', 'commander', 'git']);
    assert.deepStrictEqual(tools, [
      ...folderTools,
      'viewer',
      'diff',
      'editor',
      'canvas',
      'http',
      'paint',
      'settings',
    ]);
    assert.deepStrictEqual(backgroundTools, ['awake', 'capture', 'sizer']);
    assert.deepStrictEqual(toolOrder, [...backgroundTools, ...tools]);
  });

  test('asks before closing a tab of the Terminal, whose shell goes with it, and closes those of the other tools at once', () => {
    assert.deepStrictEqual(confirmsClose, {
      terminal: true,
      commander: false,
      git: false,
      viewer: false,
      editor: false,
      canvas: false,
      http: false,
      paint: false,
      diff: false,
      settings: false,
    });
  });
});
