import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { mounted } from './mounted';
import { letGoOfThePointer } from './pageLibraries';

const testRoot = path.join(__dirname, '..');

const staticPageLibrary =
  /^\s*(?:import\s+(?:(?!type\b)[^;]*\bfrom\s+)?|export\s+(?!type\b)[^;]*\bfrom\s+)['"](?:react-dom\/client|dompurify)['"]/m;

suite('The libraries of the page in the tests', () => {
  test('hands the animation and transition events to their handlers in a window of jsdom without AnimationEvent or TransitionEvent, as React DOM names the events it listens for once, from the window it loads in, and the file that loaded it first decided for every file after it', async () => {
    const ended: string[] = [];
    await mounted(
      <div
        className="moving"
        onAnimationEnd={() => ended.push('animation')}
        onTransitionEnd={() => ended.push('transition')}
      />,
      (main, window) => {
        assert.strictEqual('AnimationEvent' in window, false);
        const moving = main.querySelector('.moving');
        assert.ok(moving);
        for (const type of ['animationend', 'transitionend']) {
          moving.dispatchEvent(new window.Event(type, { bubbles: true }));
        }
      },
    );
    assert.deepStrictEqual(ended, ['animation', 'transition']);
  });

  test('gives the DOMPurify the page shares a window, as the page does, so its hooks can be added whichever file loaded it first, as one loaded without a window was a stub without them for every file after it', async () => {
    const { default: shared } = await import('dompurify');
    assert.strictEqual(shared.isSupported, true);
    assert.strictEqual(typeof shared.addHook, 'function');
  });

  test('lets go of the pointer a file before pressed and never let go of, as React DOM keeps the pointer pressed for every file after it and selects nothing in them', async () => {
    const selected: string[] = [];
    await mounted(
      <input
        defaultValue="notes.pdf"
        onSelect={() => selected.push('select')}
      />,
      (main, window) => {
        const field = main.querySelector('input');
        assert.ok(field);
        field.dispatchEvent(
          new window.MouseEvent('mousedown', { bubbles: true }),
        );
        letGoOfThePointer();
        field.focus();
        field.setSelectionRange(1, 1);
        field.dispatchEvent(
          new window.KeyboardEvent('keyup', { bubbles: true }),
        );
      },
    );
    assert.deepStrictEqual(selected, ['select']);
  });

  test('never imports or re-exports react-dom/client or dompurify statically in a test file, as module evaluation runs before unitSetup loads them inside a jsdom window', () => {
    for (const forbidden of [
      "import { createRoot } from 'react-dom/client';",
      "import createDOMPurify from 'dompurify';",
      "import 'react-dom/client';",
      "import {\n  createRoot,\n} from 'react-dom/client';",
      "export { createRoot } from 'react-dom/client';",
      "export * from 'dompurify';",
    ]) {
      assert.strictEqual(staticPageLibrary.test(forbidden), true, forbidden);
    }
    for (const allowed of [
      "import type { Root } from 'react-dom/client';",
      "import type { WindowLike } from 'dompurify';",
      "export type { Root } from 'react-dom/client';",
      "const { createRoot } = await import('react-dom/client');",
      "const { default: createDOMPurify } = await import('dompurify');",
    ]) {
      assert.strictEqual(staticPageLibrary.test(allowed), false, allowed);
    }
    const offenders = fs
      .readdirSync(testRoot, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.tsx?$/.test(file))
      .map((file) => file.split(path.sep).join('/'))
      .filter((file) => file !== 'helpers/pageLibraries.test.tsx')
      .filter((file) =>
        staticPageLibrary.test(
          fs.readFileSync(path.join(testRoot, file), 'utf8'),
        ),
      )
      .toSorted();
    assert.deepStrictEqual(offenders, []);
  });
});
