import * as assert from 'node:assert';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import type { EditorConfig } from '../../../../../lib/main/editorConfig';
import type { GitEnding } from '../../../../../tools/editor/main/gitEnding';
import {
  endingSourcesOf,
  textDefaultsOf,
} from '../../../../../tools/editor/main/textDefaults';
import type { EditorSettings } from '../../../../../tools/editor/shared/settings';

const settings: EditorSettings = {
  endOfLine: 'lf',
  charset: 'utf-8',
  indentStyle: 'space',
  indentSize: 4,
  files: [{ extensions: ['bat', 'cmd'], endOfLine: 'crlf' }],
  closeBrackets: false,
};

type Config = Omit<EditorConfig, 'files' | 'setIn'> &
  Partial<Pick<EditorConfig, 'setIn'>>;

function sources(config: Config = {}, git?: GitEnding) {
  const asked: string[] = [];
  return {
    asked,
    sources: {
      settings,
      editorConfig: () => Promise.resolve({ setIn: {}, ...config, files: [] }),
      gitEnding: (file: string) => {
        asked.push(file);
        return Promise.resolve(git);
      },
    },
  };
}

async function charsetOf(config: Config) {
  const { encoding, bom } = await textDefaultsOf(
    'a.txt',
    true,
    sources(config).sources,
  );
  return [encoding, bom];
}

const defaultsOf = (config: Config) =>
  textDefaultsOf('a.ts', false, sources(config).sources);

const indentOf = async (config: Config) => (await defaultsOf(config)).indent;

async function rulesOf(config: Config) {
  const { trimTrailingWhitespace, insertFinalNewline } =
    await defaultsOf(config);
  return { trimTrailingWhitespace, insertFinalNewline };
}

suite('What a file edited gets', () => {
  test('ends the lines of a new file as its .editorconfig says, else as git would check it out, else as the settings say for its extension and then for every file', async () => {
    const fromConfig = sources(
      { endOfLine: 'cr' },
      { ending: 'crlf', by: 'eol' },
    );
    assert.strictEqual(
      (await textDefaultsOf('a.txt', true, fromConfig.sources)).ending,
      'cr',
    );
    assert.deepStrictEqual(fromConfig.asked, []);
    assert.strictEqual(
      (
        await textDefaultsOf(
          'a.txt',
          true,
          sources({}, { ending: 'crlf', by: 'core.autocrlf' }).sources,
        )
      ).ending,
      'crlf',
    );
    assert.strictEqual(
      (await textDefaultsOf('run.CMD', true, sources().sources)).ending,
      'crlf',
    );
    assert.strictEqual(
      (await textDefaultsOf('a.txt', true, sources().sources)).ending,
      'lf',
    );
  });

  test('clamps excessive indentSize and tabWidth values in indentOf without throwing', async () => {
    assert.strictEqual(
      (await indentOf({ indentSize: 999_999_999 }))?.length,
      64,
    );
    assert.strictEqual(
      (await indentOf({ indentStyle: 'space', tabWidth: 999_999_999 }))?.length,
      64,
    );
  });

  test('asks git nothing for a file there already, as its own line endings decide', async () => {
    const asked = sources({}, { ending: 'crlf', by: 'core.eol' });
    await textDefaultsOf('a.txt', false, asked.sources);
    assert.deepStrictEqual(asked.asked, []);
  });

  test('lists every place the line ending of new lines and the charset of a new file may come from, in the order each overrides the next, set or not', async () => {
    const config = path.join('work', '.editorconfig');
    const set = sources(
      {
        endOfLine: 'cr',
        charset: 'latin1',
        setIn: { endOfLine: config, charset: config },
      },
      { ending: 'crlf', by: 'core.autocrlf' },
    ).sources;
    assert.deepStrictEqual(await endingSourcesOf('run.cmd', set), [
      { kind: 'editorConfig', ending: 'cr', file: config },
      { kind: 'git', ending: 'crlf', by: 'core.autocrlf' },
      { kind: 'extension', extension: 'cmd', ending: 'crlf' },
      { kind: 'settings', ending: 'lf' },
    ]);
    assert.deepStrictEqual(
      (await textDefaultsOf('run.cmd', true, set)).charsets,
      [
        {
          kind: 'editorConfig',
          encoding: 'windows-1252',
          bom: false,
          file: config,
        },
        { kind: 'settings', encoding: 'utf-8', bom: false },
      ],
    );
    assert.deepStrictEqual(await endingSourcesOf('notes', sources().sources), [
      { kind: 'editorConfig' },
      { kind: 'git' },
      { kind: 'extension', extension: '' },
      { kind: 'settings', ending: 'lf' },
    ]);
    assert.deepStrictEqual(
      (await textDefaultsOf('notes', true, sources().sources)).charsets,
      [
        { kind: 'editorConfig' },
        { kind: 'settings', encoding: 'utf-8', bom: false },
      ],
    );
  });

  test('writes a new file in the charset of its .editorconfig or the settings, a byte order mark for utf-8-bom and UTF-16', async () => {
    assert.deepStrictEqual(await charsetOf({}), ['utf-8', false]);
    assert.deepStrictEqual(await charsetOf({ charset: 'utf-8-bom' }), [
      'utf-8',
      true,
    ]);
    assert.deepStrictEqual(await charsetOf({ charset: 'utf-16le' }), [
      'utf-16le',
      true,
    ]);
    assert.deepStrictEqual(await charsetOf({ charset: 'latin1' }), [
      'windows-1252',
      false,
    ]);
  });

  test('indents as the .editorconfig says over what the file shows, and as the settings say where neither does', async () => {
    const { charsets: _, ...defaults } = await defaultsOf({
      indentStyle: 'tab',
    });
    assert.deepStrictEqual(defaults, {
      ending: 'lf',
      encoding: 'utf-8',
      bom: false,
      indent: '\t',
      fallbackIndent: '    ',
    });
    assert.strictEqual(
      (await defaultsOf({ indentStyle: 'space', indentSize: 2 })).indent,
      '  ',
    );
    assert.strictEqual((await defaultsOf({})).indent, undefined);
    assert.deepStrictEqual(
      [
        (
          await defaultsOf({
            indentStyle: 'space',
            indentSize: 2,
            setIn: { indentSize: 'b/.editorconfig' },
          })
        ).indentFile,
        (
          await defaultsOf({
            indentStyle: 'tab',
            setIn: { indentStyle: 'a/.editorconfig' },
          })
        ).indentFile,
      ],
      ['b/.editorconfig', 'a/.editorconfig'],
    );
  });

  test('indents by spaces where the .editorconfig gives indent_size alone, by as many as tab_width where it says spaces with no indent_size or with indent_size of tab, and by four where neither tells how many', async () => {
    assert.deepStrictEqual(
      [
        await indentOf({ indentSize: 3 }),
        await indentOf({ indentStyle: 'space', tabWidth: 2 }),
        await indentOf({ indentStyle: 'space' }),
        await indentOf({ indentStyle: 'tab', indentSize: 2 }),
      ],
      ['   ', '  ', '    ', String.fromCharCode(9)],
    );
  });

  test('draws a tab as wide as tab_width of its .editorconfig says, else as indent_size, as the EditorConfig spec defaults one to the other, else leaves it to the settings', async () => {
    assert.deepStrictEqual(
      [
        (
          await defaultsOf({
            tabWidth: 8,
            indentSize: 2,
            setIn: { tabWidth: 'a/.editorconfig' },
          })
        ).tabSize,
        (await defaultsOf({ indentStyle: 'tab', indentSize: 2 })).tabSize,
        (await defaultsOf({})).tabSize,
      ],
      [
        { size: 8, key: 'tab_width', file: 'a/.editorconfig' },
        { size: 2, key: 'indent_size' },
        undefined,
      ],
    );
  });

  test('trims the blanks ending the lines edited and ends the file with a line break only where its .editorconfig says so, false or unset leaving them as they are', async () => {
    assert.deepStrictEqual(
      [
        await rulesOf({
          trimTrailingWhitespace: true,
          insertFinalNewline: true,
        }),
        await rulesOf({ trimTrailingWhitespace: true }),
        await rulesOf({ insertFinalNewline: true }),
        await rulesOf({
          trimTrailingWhitespace: false,
          insertFinalNewline: false,
        }),
        await rulesOf({}),
      ],
      [
        { trimTrailingWhitespace: true, insertFinalNewline: true },
        { trimTrailingWhitespace: true, insertFinalNewline: undefined },
        { trimTrailingWhitespace: undefined, insertFinalNewline: true },
        { trimTrailingWhitespace: undefined, insertFinalNewline: undefined },
        { trimTrailingWhitespace: undefined, insertFinalNewline: undefined },
      ],
    );
  });
});
