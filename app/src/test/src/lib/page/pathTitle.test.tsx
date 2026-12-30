import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { suite, test } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PathTitle } from '../../../../lib/page/pathTitle';
import { tipOf } from '../../../../lib/page/tips';
import { namedFile, namedFolder } from '../../../../lib/shared/sentences';
import { folderLooks } from '../../../../tools/commander/page/headerLooks';
import { fileLooks } from '../../../../tools/viewer/page/fileLooks';
import { PathLooksContext } from '../../../../lib/page/pathLooks';
import { fileColorsOf } from '../../../../lib/page/fileColors';
import type { PartLooks } from '../../../../lib/page/pathLooks';

const colors = fileColorsOf([
  { extensions: ['eml'], colors: { light: 'orange', dark: 'orange' } },
  { extensions: ['zip'], colors: { light: 'teal', dark: 'teal' } },
]);

const titled = (path: string, looks: PartLooks, file = false) =>
  renderToStaticMarkup(
    <PathLooksContext
      value={{
        subscribe: () => () => {},
        fileColors: () => colors,
        known: () => new Map(),
        ask: () => {},
        know: () => {},
        dotHides: () => false,
      }}
    >
      <PathTitle path={path} file={file} looks={looks} />
    </PathLooksContext>,
  );

const inner = (html: string) =>
  new JSDOM(html).window.document.querySelector('.path-title')?.innerHTML;

const tipOfHtml = (html: string) => {
  const el = new JSDOM(html).window.document.querySelector('.path-title');
  assert.ok(el);
  return tipOf(el);
};

suite('The path of a commander title', () => {
  test('shows the folders, the separator after them included, apart from the name, as the folders give way first when the path is too long, left to right within folders cut from their start, and carries a cut-only tooltip of the full path', () => {
    const html = titled(
      'C:\\Downloads\\notes.txt',
      fileLooks([false, false, false]),
      true,
    );
    assert.strictEqual(
      inner(html),
      '<span class="path-text"><span class="path-folder"><span dir="ltr"><span class="path-part">C:\\</span><span class="path-part">Downloads</span>\\</span></span><span class="path-end"><span class="path-name path-part">notes.txt</span></span></span>',
    );
    assert.deepStrictEqual(tipOfHtml(html), {
      said: [namedFile('C:\\Downloads\\notes.txt')],
      at: 'below',
      cut: true,
    });
    assert.deepStrictEqual(
      tipOfHtml(
        titled('C:\\Downloads', folderLooks([false, false], undefined)),
      ),
      {
        said: [namedFolder('C:\\Downloads')],
        at: 'below',
        cut: true,
      },
    );
    assert.strictEqual(
      tipOfHtml(titled('', folderLooks([], undefined))),
      undefined,
    );
  });

  test('names the root of a drive whole, as it has no folders', () => {
    assert.strictEqual(
      inner(titled('C:\\', folderLooks([false], undefined))),
      '<span class="path-text"><span class="path-end"><span class="path-name path-part">C:\\</span></span></span>',
    );
  });

  test('dims each hidden part, folders and name alike, as each own row is, leaving the others and the separators as they are', () => {
    assert.strictEqual(
      inner(
        titled(
          'C:\\ProgramData\\cache\\.lock',
          fileLooks([false, true, false, true]),
        ),
      ),
      '<span class="path-text"><span class="path-folder"><span dir="ltr"><span class="path-part">C:\\</span><span class="path-part hidden">ProgramData</span>\\<span class="path-part">cache</span>\\</span></span><span class="path-end"><span class="path-name path-part hidden">.lock</span></span></span>',
    );
  });

  test('colors a file as the commander lists it, and no folder', () => {
    assert.strictEqual(
      inner(
        titled('C:\\Downloads\\order.eml', fileLooks([false, false, false])),
      ),
      '<span class="path-text"><span class="path-folder"><span dir="ltr"><span class="path-part">C:\\</span><span class="path-part">Downloads</span>\\</span></span><span class="path-end"><span class="path-name path-part colored" style="--file-color:light-dark(orange, orange)">order.eml</span></span></span>',
    );
    assert.strictEqual(
      inner(
        titled(
          'C:\\mail.eml\\inbox',
          folderLooks([false, false, false], undefined),
        ),
      ),
      '<span class="path-text"><span class="path-folder"><span dir="ltr"><span class="path-part">C:\\</span><span class="path-part">mail.eml</span>\\</span></span><span class="path-end"><span class="path-name path-part">inbox</span></span></span>',
    );
  });

  test('colors the archive a folder shown is inside as its file, whether the path ends with it or goes on inside it', () => {
    assert.strictEqual(
      inner(
        titled(
          'C:\\Downloads\\a.zip\\docs',
          folderLooks([false, false, false, false], 'C:\\Downloads\\a.zip'),
        ),
      ),
      '<span class="path-text"><span class="path-folder"><span dir="ltr"><span class="path-part">C:\\</span><span class="path-part">Downloads</span>\\<span class="path-part colored" style="--file-color:light-dark(teal, teal)">a.zip</span>\\</span></span><span class="path-end"><span class="path-name path-part">docs</span></span></span>',
    );
    assert.strictEqual(
      inner(
        titled(
          'C:\\Downloads\\a.zip',
          folderLooks([false, false, false], 'C:\\Downloads\\a.zip'),
        ),
      ),
      '<span class="path-text"><span class="path-folder"><span dir="ltr"><span class="path-part">C:\\</span><span class="path-part">Downloads</span>\\</span></span><span class="path-end"><span class="path-name path-part colored" style="--file-color:light-dark(teal, teal)">a.zip</span></span></span>',
    );
  });
});
