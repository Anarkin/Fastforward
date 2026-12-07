import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { importsIn, usesOf } from './sourceGraph';

suite('Source graph', () => {
  test('finds every kind of import a file makes of another, a bare one too, so the rules over imports see what a tool takes from another', () => {
    assert.deepStrictEqual(
      importsIn(
        'tools/terminal/page/tool.tsx',
        [
          "import { a } from '../../git/page/a';",
          "import type { B } from './b';",
          "const c = await import('../../viewer/page/c.js');",
          "import '../../git/page/side';",
          "import './style.css';",
          "import { d } from 'react';",
        ].join('\n'),
      ),
      [
        'tools/git/page/a',
        'tools/terminal/page/b',
        'tools/viewer/page/c',
        'tools/git/page/side',
        'tools/terminal/page/style.css',
      ],
    );
  });

  test('tracks worker scripts launched by path.join as used by their host module', () => {
    assert.ok(
      usesOf('lib/main/patternSearch.ts').includes('lib/main/patternWorker.ts'),
    );
  });
});
