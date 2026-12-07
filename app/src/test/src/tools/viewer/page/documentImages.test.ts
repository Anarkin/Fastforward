import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  documentImagePath,
  previewImages,
} from '../../../../../tools/viewer/page/documentImages';
import { viewedFileUrl } from '../../../../../tools/viewer/shared/files';
import { webImageUrl } from '../../../../../tools/viewer/shared/webImages';

const from = (src: string) => documentImagePath('docs/guide/a.md', src);

suite('Images in documents', () => {
  test('finds an image by its path from the document, or from the root as GitHub does, never outside the repository nor on a server, so opening a document tells no server, and only an image', () => {
    assert.strictEqual(from('shot.png'), 'docs/guide/shot.png');
    assert.strictEqual(
      from('./img/shot.png?raw=1#x'),
      'docs/guide/img/shot.png',
    );
    assert.strictEqual(from('../../logo.png'), 'logo.png');
    assert.strictEqual(from('/assets/my%20logo.png'), 'assets/my logo.png');
    for (const outside of [
      '../../../up.png',
      'https://example.com/a.png',
      '//example.com/a.png',
      'data:image/png;base64,AA',
      'C:/a.png',
      '%E0%A4%A.png',
      '/',
    ]) {
      assert.strictEqual(from(outside), undefined, outside);
    }
    assert.strictEqual(documentImagePath('README.md', 'a.png'), 'a.png');
    assert.strictEqual(from('notes.txt'), undefined);
  });

  test('takes a backslash in an image path for a slash, as browsers do, and an encoded one as well, so a path written on Windows finds the image on both sides and never leaves the repository', () => {
    assert.strictEqual(from('img\\shot.png'), 'docs/guide/img/shot.png');
    assert.strictEqual(from('..\\..\\logo.png'), 'logo.png');
    assert.strictEqual(from('\\assets\\a.png'), 'assets/a.png');
    assert.strictEqual(from('img%5Cshot.png'), 'docs/guide/img/shot.png');
    assert.strictEqual(from('..%5C..%5Clogo.png'), 'logo.png');
    for (const outside of [
      '..\\..\\..\\up.png',
      '\\\\example.com\\a.png',
      '..%5C..%5C..%5Cup.png',
    ]) {
      assert.strictEqual(from(outside), undefined, outside);
    }
  });

  test('shows an image of the document by the file the viewer serves, and one on the web over https by the main process, which fetches it, as the page reaches no server itself, and nothing for one over plain http', () => {
    const images = previewImages('C:\\docs\\README.md', '1', 3);
    const shown = (src: string) => {
      const path = images.path(src);
      return path === undefined ? undefined : images.url(path);
    };
    assert.deepStrictEqual(
      [
        'logo.png',
        'https://github.com/a/b/actions/workflows/ci.yml/badge.svg',
        'http://example.com/a.png',
        '//example.com/a.png',
      ].map(shown),
      [
        viewedFileUrl('1', 'C:/docs/logo.png', 3),
        webImageUrl(
          '1',
          'https://github.com/a/b/actions/workflows/ci.yml/badge.svg',
        ),
        undefined,
        undefined,
      ],
    );
  });

  test('preserves volume roots for root-relative images and blocks climbing past POSIX, drive, or UNC roots or encoded schemes', () => {
    assert.strictEqual(
      documentImagePath('/repo/docs/a.md', '/images/logo.png'),
      '/images/logo.png',
    );
    assert.strictEqual(
      documentImagePath('C:/repo/docs/a.md', '/images/logo.png'),
      'C:/images/logo.png',
    );
    assert.strictEqual(
      documentImagePath('C:\\repo\\docs\\a.md', '/images/logo.png'),
      'C:/images/logo.png',
    );
    assert.strictEqual(
      documentImagePath('//server/share/docs/a.md', '/images/logo.png'),
      '//server/share/images/logo.png',
    );
    assert.strictEqual(
      documentImagePath('//server/share/docs/a.md', '../b.png'),
      '//server/share/b.png',
    );
    for (const [doc, src] of [
      ['/docs/a.md', '../../etc/logo.png'],
      ['C:/docs/a.md', '../../D:/logo.png'],
      ['//server/share/docs/a.md', '../../evil/s/logo.png'],
      ['//server/share/docs/a.md', '../../../evil/s/logo.png'],
      ['/docs/a.md', '/../../logo.png'],
      ['/docs/a.md', '%2F%2Fevil.com/a.png'],
      ['C:/docs/a.md', '%5C%5Cevil%5Cshare%5Ca.png'],
      ['/docs/a.md', 'file%3A///a.png'],
    ] as const) {
      assert.strictEqual(
        documentImagePath(doc, src),
        undefined,
        `${doc} ${src}`,
      );
    }
  });
});
