import * as assert from 'node:assert';
import { renderToStaticMarkup } from 'react-dom/server';
import { suite, test } from 'vitest';
import { Toolbar } from '../../../../lib/page/toolbar';

suite('Toolbar', () => {
  test('holds what it is given in one element that is a toolbar, with the classes and the attributes of its own it is given after that', () => {
    assert.strictEqual(
      renderToStaticMarkup(
        <Toolbar>
          <button />
          <button />
        </Toolbar>,
      ),
      '<div class="toolbar"><button></button><button></button></div>',
    );
    assert.strictEqual(
      renderToStaticMarkup(
        <Toolbar className="column-start" role="group" aria-label="Layout">
          <Toolbar className="segmented" />
        </Toolbar>,
      ),
      '<div class="toolbar column-start" role="group" aria-label="Layout"><div class="toolbar segmented"></div></div>',
    );
  });
});
