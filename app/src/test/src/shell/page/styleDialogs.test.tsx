import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { createGitStore, GitStore } from '../../../../tools/git/page/store';
import { MenuButton } from '../../../../lib/page/menu';
import { defaultScrolling } from '../../../../lib/page/scrollSettings';
import { Name } from '../../../../lib/page/name';
import { ConfirmPopup } from '../../../../shell/page/confirmPopup';
import { PromptPopup } from '../../../../shell/page/promptPopup';
import { ClonePopup } from '../../../../tools/git/page/clonePopup';
import { cascaded } from '../../../helpers/cascade';
import { noop, looks } from './stylesheetFixtures';
import { allWithClass, rendered, withClass } from '../../../helpers/markup';

const widthOf = (className: string) =>
  cascaded(rendered(<div className={className} />), 'width');

suite('Style', () => {
  test('draws the button of a dialog the keyboard moved the focus to as a menu draws the item the keyboard is on, tinted inside the outline of focus, the default button then plain, as Enter presses the one focused', () => {
    const row = rendered(
      <div className="confirm-buttons">
        <button className="confirm-button">Cancel</button>
        <button className="confirm-button default">OK</button>
      </div>,
    );
    const [cancel, ok] = allWithClass(row, 'confirm-button');
    const item = withClass(
      rendered(
        <div className="menu">
          <div className="menu-entry">
            <button className="menu-item">Terminal</button>
          </div>
        </div>,
      ),
      'menu-item',
    );
    const asItem = {
      color: 'inherit',
      background: cascaded(item, 'background', { focus: item }),
    };
    assert.strictEqual(asItem.background, 'var(--selection-background)');
    looks(ok, {
      color: 'var(--color-focus-foreground)',
      background: 'var(--color-focus)',
    });
    looks(cancel, { background: 'var(--color-background)' });
    looks(cancel, asItem, { focus: cancel });
    looks(
      ok,
      { color: 'inherit', background: 'var(--color-background)' },
      { focus: cancel },
    );
    looks(ok, asItem, { focus: ok });
  });

  test('spaces the items of the path menu from the edges of its window as a menu spaces its items from its own, the path above them in from the side as the title is', () => {
    const body = rendered(
      <div className="open-with-body">
        <div className="open-with-path" />
        <div className="menu open-with-menu" />
      </div>,
    );
    looks(body, { padding: undefined, gap: undefined });
    looks(withClass(body, 'open-with-menu'), {
      padding: 'var(--menu-padding)',
    });
    looks(withClass(body, 'open-with-path'), { padding: '12px 16px 0' });
  });

  test('paints the default button of a confirmation in the color of focus, hovered or not, so it shows what Enter does', () => {
    const popup = rendered(
      <ConfirmPopup
        title="Close Tab"
        message="Are you sure?"
        confirm="Close"
        onConfirm={noop}
        onCancel={noop}
      />,
    );
    const blue = {
      color: 'var(--color-focus-foreground)',
      background: 'var(--color-focus)',
    };
    looks(withClass(popup, 'confirm-button', 'default'), blue);
    looks(withClass(popup, 'confirm-button', 'default'), blue, {
      hover: withClass(popup, 'confirm-button', 'default'),
    });
  });

  test('writes the names, paths and addresses typed into a dialog in the font of the app, as the app writes every name and path it shows', () => {
    const store = createGitStore(noop, {
      clone: {
        view: { kind: 'form', url: '', folder: '/code', name: '' },
        form: 1,
        folder: undefined,
        target: undefined,
      },
    });
    const clone = rendered(
      <GitStore value={store}>
        <ClonePopup />
      </GitStore>,
    );
    const prompt = rendered(
      <PromptPopup
        title="New Folder"
        message="Make a folder"
        label="Name"
        confirm="Make"
        problemOf={() => undefined}
        typed={undefined}
        onTyped={noop}
        onConfirm={noop}
        onCancel={noop}
      />,
    );
    const fields = [
      withClass(prompt, 'prompt-input'),
      ...allWithClass(clone, 'prompt-input'),
    ];
    assert.strictEqual(fields.length, 4);
    for (const field of fields) {
      looks(field, {
        'font-family': 'var(--font-family)',
        'font-size': 'var(--font-size)',
      });
    }
  });

  test('sets a name in a dialog in the font of the sentence around it, with no tint or padding around it, the same on a line of its own as in a sentence, each piece of a path kept whole on a line unless it alone is wider', () => {
    const popup = rendered(
      <ConfirmPopup
        title="Copy"
        lines={[
          { label: 'Copy', text: '3 items' },
          { label: 'To', name: 'D:\\photos' },
        ]}
        confirm="Copy"
        onConfirm={noop}
        onCancel={noop}
      />,
    );
    const name = withClass(popup, 'name');
    looks(name, {
      'font-family': 'var(--font-family)',
      'font-size': 'var(--font-size)',
    });
    assert.deepStrictEqual(
      ['background', 'padding'].map((property) => cascaded(name, property)),
      [undefined, undefined],
    );
    for (const piece of name.children) {
      looks(piece, {
        display: 'inline-block',
        'max-width': '100%',
        'overflow-wrap': 'anywhere',
      });
    }
    looks(withClass(popup, 'name-lines'), {
      display: 'grid',
      'grid-template-columns': 'auto minmax(0, 1fr)',
    });
  });

  test('writes every label, value, status and note of a dialog in the color of its text, none dimmed, as the labels of its fields are', () => {
    const lines = rendered(
      <ConfirmPopup
        title="Copy"
        lines={[
          { label: '', text: '3 items' },
          { label: 'To', name: 'D:\\photos' },
        ]}
        confirm="Copy"
        onConfirm={noop}
        onCancel={noop}
      />,
    );
    assert.deepStrictEqual(
      [
        ...allWithClass(lines, 'name-label').map((label) =>
          cascaded(label, 'color'),
        ),
        ...[
          'transfer-sides',
          'open-with-folders',
          'transfer-current',
          'progress-counts',
          'pack-note',
          'prompt-note',
          'clone-detail',
        ].map((box) => cascaded(rendered(<div className={box} />), 'color')),
      ],
      Array.from({ length: 9 }, () => undefined),
    );
  });

  test('writes a path in a dialog, a sentence or a menu in the font of the app with no tint behind it, as a path of a side is written, its parts in their colors', () => {
    const popup = rendered(
      <ConfirmPopup
        title="Copy"
        lines={[
          { label: 'Copy', name: 'C:\\Code\\a.txt', path: 'file' },
          { label: 'To', name: 'D:\\photos', path: 'folder' },
        ]}
        confirm="Copy"
        onConfirm={noop}
        onCancel={noop}
      />,
    );
    const paths = allWithClass(popup, 'name');
    assert.strictEqual(paths.length, 2);
    for (const path of paths) {
      looks(path, {
        'font-family': 'var(--font-family)',
        'font-size': 'var(--font-size)',
      });
      assert.deepStrictEqual(
        ['background', 'padding'].map((property) => cascaded(path, property)),
        [undefined, undefined],
      );
    }
  });

  test('makes the shortcuts 1000 px wide and every other dialog 600 px, each narrower only with its window', () => {
    assert.deepStrictEqual(
      [
        'shortcuts-popup shortcuts-window',
        'shortcuts-popup about-popup',
        'shortcuts-popup confirm-popup',
        'shortcuts-popup open-with-popup',
        'shortcuts-popup confirm-popup pack-popup',
        'shortcuts-popup confirm-popup transfer-popup',
        'shortcuts-popup clone-popup',
      ].map(widthOf),
      [
        'min(1000px, 100%)',
        'min(600px, 100%)',
        'min(600px, 100%)',
        'min(600px, 100%)',
        'min(600px, calc(100vw - 32px))',
        'min(600px, 100%)',
        'min(600px, 100%)',
      ],
    );
  });

  test('lines the check boxes of a dialog up with its labels, without the margin the browser gives them', () => {
    for (const className of ['pack-check', 'transfer-all']) {
      const label = rendered(
        <label className={className}>
          <input type="checkbox" />
        </label>,
      );
      const [box] = label.children;
      looks(box, { margin: '0' });
    }
  });

  test('writes a name on a button in the font of the app, as everywhere, with no tint or padding of its own', () => {
    const name = withClass(
      rendered(
        <MenuButton
          scrolling={defaultScrolling}
          title="Drive"
          label="C:"
          path
          items={[]}
        />,
      ),
      'name',
    );
    looks(name, { 'font-family': 'var(--font-family)' });
    assert.deepStrictEqual(
      ['background', 'padding'].map((property) => cascaded(name, property)),
      [undefined, undefined],
    );
  });

  test('keeps the spaces of a name that follow a separator, which a piece of a path kept whole would drop at its start, as in the characters a name cannot hold', () => {
    const name = withClass(rendered(<Name>{'\\ / : * ?'}</Name>), 'name');
    assert.strictEqual(name.children.length, 3);
    for (const piece of name.children) {
      looks(piece, { 'white-space': 'pre-wrap' });
    }
  });
});
