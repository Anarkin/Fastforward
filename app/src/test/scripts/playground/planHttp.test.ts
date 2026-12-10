import * as assert from 'node:assert';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import * as filesPlan from '../../../../scripts/playground/filesPlan.mts';
import { parseHttpAtCursor } from '../../../tools/http/main/parser';

suite('Playground HTTP files', () => {
  test('holds an http folder with sample.http, focused .http and .rest request files whose ### blocks all parse as requests, and every companion payload file their < ./payloads/... includes point at', () => {
    const made = filesPlan.plan({ platform: 'win32' });
    const paths = new Set(made.items.map((item) => item.path));
    const httpFiles = made.items.filter(
      (item): item is Extract<filesPlan.Item, { readonly kind: 'file' }> =>
        item.kind === 'file' &&
        item.path.startsWith('http/') &&
        /\.(?:http|rest)$/.test(item.path),
    );
    assert.deepStrictEqual(httpFiles.map((item) => item.path).toSorted(), [
      'http/graphql.http',
      'http/legacy.rest',
      'http/responses-and-media.http',
      'http/rest-crud.http',
      'http/sample.http',
      'http/uploads-and-files.http',
    ]);
    const playgroundRoot = path.resolve('/playground');
    const baseFolder = path.join(playgroundRoot, 'http');
    const referencedFiles: string[] = [];
    let sampleRequests = 0;

    for (const item of httpFiles) {
      const text = Buffer.from(item.content()).toString('utf8');
      const offsets = [...text.matchAll(/^#{3,}(?:\s.*)?$/gm)].map(
        (match) => match.index,
      );
      assert.ok(offsets.length >= 4, item.path);
      for (const offset of offsets) {
        const draft = parseHttpAtCursor(text, offset, baseFolder);
        assert.ok(draft !== undefined, `${item.path}@${offset}`);
        if (item.path === 'http/sample.http') {
          sampleRequests += 1;
        }
        if (draft.body.rawFile !== undefined) {
          const resolved = path.resolve(baseFolder, draft.body.rawFile);
          const rel = path
            .relative(playgroundRoot, resolved)
            .replaceAll('\\', '/');
          assert.ok(!rel.startsWith('..') && !path.isAbsolute(rel), rel);
          referencedFiles.push(rel);
        }
        for (const part of draft.body.multipart) {
          if (part.kind === 'file') {
            const resolved = path.resolve(baseFolder, part.value);
            const rel = path
              .relative(playgroundRoot, resolved)
              .replaceAll('\\', '/');
            assert.ok(!rel.startsWith('..') && !path.isAbsolute(rel), rel);
            referencedFiles.push(rel);
          }
        }
      }
    }

    assert.ok(sampleRequests >= 60, String(sampleRequests));
    assert.ok(referencedFiles.length >= 7, String(referencedFiles.length));
    assert.deepStrictEqual(
      referencedFiles.filter((where) => !paths.has(where)),
      [],
    );
  });
});
