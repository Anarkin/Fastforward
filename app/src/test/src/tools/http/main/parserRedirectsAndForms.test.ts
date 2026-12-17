import * as assert from 'node:assert';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { parseHttpAtCursor } from '../../../../../tools/http/main/parser';

const offsetOf = (text: string, needle: string): number => {
  const at = text.indexOf(needle);
  assert.notStrictEqual(at, -1, `missing ${needle}`);
  return at;
};

const bodyOf = (contentType: string, ...lines: readonly string[]): string => {
  const parsed = parseHttpAtCursor(
    [
      'POST https://example.test',
      `Content-Type: ${contentType}`,
      '',
      ...lines,
    ].join('\n'),
    0,
  );
  assert.ok(parsed);
  return parsed.rawText;
};

suite('HTTP parser redirects, multipart boundaries, and curl forms', () => {
  test('keeps trailing @variables after >> redirects out of GET bodies, preserves >> in markdown/plain bodies, handles RFC 2046 multipart boundary whitespace, and splits curl -F attributes outside quotes', () => {
    const redirectThenVar = [
      '### First',
      'GET https://example.test/one',
      '',
      '>> ./out.json',
      '@nextHost = https://two.example',
      '',
      '### Second',
      'GET {{nextHost}}/two',
    ].join('\n');
    const first = parseHttpAtCursor(
      redirectThenVar,
      offsetOf(redirectThenVar, '### First'),
    );
    const second = parseHttpAtCursor(
      redirectThenVar,
      offsetOf(redirectThenVar, '### Second'),
    );
    assert.strictEqual(first?.body.kind, 'none');
    assert.strictEqual(first?.rawText, '');
    assert.strictEqual(
      second?.variables.find((v) => v.name === 'nextHost')?.value,
      'https://two.example',
    );

    const mdQuote = ['# Title', '', '>> nested quote', '', '>> ./file.json'];
    assert.strictEqual(bodyOf('text/markdown', ...mdQuote), mdQuote.join('\n'));
    assert.strictEqual(
      bodyOf('text/plain', 'line one', '>> still body'),
      'line one\n>> still body',
    );
    assert.strictEqual(
      bodyOf('text/plain', 'line one', '', '>> nested prose here'),
      'line one\n\n>> nested prose here',
    );

    const mpWhitespace = [
      'POST https://api.example/upload',
      'Content-Type: multipart/form-data; boundary=----B',
      '',
      '------B   ',
      'Content-Disposition: form-data; name="a"',
      '',
      'alpha',
      '------B\t',
      'Content-Disposition: form-data; name="b"',
      '',
      'beta',
      '------B--  ',
    ].join('\r\n');
    const mp = parseHttpAtCursor(mpWhitespace, 0);
    assert.deepStrictEqual(
      mp?.body.multipart.map(({ name, value }) => ({ name, value })),
      [
        { name: 'a', value: 'alpha' },
        { name: 'b', value: 'beta' },
      ],
    );

    const curlParts = parseHttpAtCursor(
      [
        'curl -X POST https://api.example/form \\',
        `  -F 'note="a;b";type=text/plain; charset=utf-8' \\`,
        `  -F 'payload={"a":"x;y"};type=application/json;charset=utf-8' \\`,
        `  -F 'doc=@"a;b.txt";filename="c;d.txt";type=text/csv; charset=utf-8' \\`,
        `  -F 'plain=hello;world' \\`,
        `  -F "apos=@O'Brien.txt;type=text/plain" \\`,
        `  -F "msg=don't stop;type=text/plain" \\`,
        `  -F "ren=@file.txt;filename=O'Brien.txt;type=text/plain" \\`,
        `  -F 'pad= hello '`,
      ].join('\n'),
      0,
      '/work',
    );
    assert.deepStrictEqual(
      curlParts?.body.multipart.map(
        ({ name, kind, value, contentType, fileName }) => ({
          name,
          kind,
          value,
          contentType,
          ...(fileName !== undefined && { fileName }),
        }),
      ),
      [
        {
          name: 'note',
          kind: 'text',
          value: 'a;b',
          contentType: 'text/plain; charset=utf-8',
        },
        {
          name: 'payload',
          kind: 'text',
          value: '{"a":"x;y"}',
          contentType: 'application/json;charset=utf-8',
        },
        {
          name: 'doc',
          kind: 'file',
          value: path.resolve('/work', 'a;b.txt'),
          contentType: 'text/csv; charset=utf-8',
          fileName: 'c;d.txt',
        },
        {
          name: 'plain',
          kind: 'text',
          value: 'hello;world',
          contentType: '',
        },
        {
          name: 'apos',
          kind: 'file',
          value: path.resolve('/work', "O'Brien.txt"),
          contentType: 'text/plain',
          fileName: "O'Brien.txt",
        },
        {
          name: 'msg',
          kind: 'text',
          value: "don't stop",
          contentType: 'text/plain',
        },
        {
          name: 'ren',
          kind: 'file',
          value: path.resolve('/work', 'file.txt'),
          contentType: 'text/plain',
          fileName: "O'Brien.txt",
        },
        {
          name: 'pad',
          kind: 'text',
          value: ' hello ',
          contentType: '',
        },
      ],
    );
  });
});
