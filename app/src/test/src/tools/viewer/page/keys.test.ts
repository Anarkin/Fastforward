import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  viewerKey,
  type ViewerKeys,
} from '../../../../../tools/viewer/page/keys';
import { keyPress } from '../../../../helpers/keys';

const text: ViewerKeys = { mode: 'text', readsText: true, showsImage: false };
const hex: ViewerKeys = { mode: 'hex', readsText: false, showsImage: false };
const image: ViewerKeys = {
  mode: 'preview',
  readsText: false,
  showsImage: true,
};
const document: ViewerKeys = {
  mode: 'preview',
  readsText: false,
  showsImage: false,
  showsCode: true,
};

suite('Viewer keys', () => {
  test('finds in the file on Mod+F and F3 and shows it as hex, text or a preview on 1, 2 and 3, whatever it shows', () => {
    assert.deepStrictEqual(viewerKey(keyPress('f', { ctrlKey: true }), hex), {
      kind: 'find',
    });
    for (const shown of [text, hex, image]) {
      assert.deepStrictEqual(viewerKey(keyPress('F3'), shown), {
        kind: 'findNext',
      });
    }
    assert.deepStrictEqual(viewerKey(keyPress('3'), text), {
      kind: 'viewAs',
      mode: 'preview',
    });
    assert.deepStrictEqual(viewerKey(keyPress('1'), image), {
      kind: 'viewAs',
      mode: 'hex',
    });
  });

  test('chooses the encoding only of a text, and the language and wrapping only while text is read, and shows whitespace in hex too, as its characters mark whitespace', () => {
    assert.deepStrictEqual(viewerKey(keyPress('e'), text), {
      kind: 'encoding',
    });
    assert.strictEqual(viewerKey(keyPress('e'), hex), undefined);
    assert.deepStrictEqual(viewerKey(keyPress('l'), text), {
      kind: 'language',
    });
    assert.deepStrictEqual(viewerKey(keyPress('w'), text), { kind: 'wrap' });
    assert.deepStrictEqual(viewerKey(keyPress('.'), text), {
      kind: 'whitespace',
    });
    for (const key of ['l', 'w']) {
      assert.strictEqual(viewerKey(keyPress(key), hex), undefined, key);
    }
    assert.deepStrictEqual(viewerKey(keyPress('.'), hex), {
      kind: 'whitespace',
    });
  });

  test('shows and hides whitespace on its key while a Markdown document is previewed too, as its code blocks dot their spaces as a text does, and leaves wrapping and the language to a text', () => {
    assert.deepStrictEqual(viewerKey(keyPress('.'), document), {
      kind: 'whitespace',
    });
    for (const key of ['l', 'w']) {
      assert.strictEqual(viewerKey(keyPress(key), document), undefined, key);
    }
    assert.strictEqual(viewerKey(keyPress('.'), image), undefined);
  });

  test('opens the menu of the versions of the file on V, whatever it shows', () => {
    for (const shown of [text, hex, image]) {
      assert.deepStrictEqual(viewerKey(keyPress('v'), shown), {
        kind: 'version',
      });
    }
  });

  test('compares the version shown with the one before it on Shift+F3, as the commander compares on it, whatever it shows', () => {
    for (const shown of [text, hex, image]) {
      assert.deepStrictEqual(
        viewerKey(keyPress('F3', { shiftKey: true }), shown),
        { kind: 'compareVersions' },
      );
    }
  });

  test('edits the file on F4, whatever it shows', () => {
    for (const shown of [text, hex, image]) {
      assert.deepStrictEqual(viewerKey(keyPress('F4'), shown), {
        kind: 'edit',
      });
    }
  });

  test('shows an image at its real size on F only while an image is shown, leaving other keys alone', () => {
    assert.deepStrictEqual(viewerKey(keyPress('f'), image), {
      kind: 'realSize',
    });
    assert.strictEqual(viewerKey(keyPress('f'), text), undefined);
    assert.strictEqual(viewerKey(keyPress('x'), text), undefined);
  });
});
