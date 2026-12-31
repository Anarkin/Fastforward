import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { globMatches } from '../../../../lib/main/editorGlobs';

const matches = (glob: string, file: string) => globMatches(glob, file);

suite('EditorConfig globs', () => {
  test('matches the globs of its sections as EditorConfig does, a name without a slash in any folder and one with a slash from the folder of the file', () => {
    assert.ok(matches('*', 'src/a.ts'));
    assert.ok(matches('*.ts', 'src/deep/a.ts'));
    assert.ok(!matches('*.ts', 'src/a.tsx'));
    assert.ok(matches('{*.cmd,*.bat}', 'run.bat'));
    assert.ok(matches('src/*.ts', 'src/a.ts'));
    assert.ok(!matches('src/*.ts', 'src/deep/a.ts'));
    assert.ok(matches('src/**.ts', 'src/deep/a.ts'));
    assert.ok(matches('file?.txt', 'file1.txt'));
    assert.ok(matches('[ab].txt', 'b.txt'));
    assert.ok(!matches('[!ab].txt', 'b.txt'));
    assert.ok(matches('[a-c].txt', 'b.txt'));
    assert.ok(!matches('[a-c].txt', 'd.txt'));
    assert.ok(!matches('[a-c].txt', '-.txt'));
    assert.ok(matches('v{1..3}.txt', 'v2.txt'));
    assert.ok(!matches('v{1..3}.txt', 'v4.txt'));
  });

  test('takes a sign of a glob escaped by a backslash for the character itself, as EditorConfig does, and a brace or a bracket never closed for itself too', () => {
    assert.ok(matches('a\\*b', 'a*b'));
    assert.ok(!matches('a\\*b', 'aab'));
    assert.ok(matches('file\\?.txt', 'file?.txt'));
    assert.ok(!matches('file\\?.txt', 'file1.txt'));
    assert.ok(matches('\\[x].txt', '[x].txt'));
    assert.ok(!matches('\\[x].txt', 'x.txt'));
    assert.ok(matches('\\{a,b}', '{a,b}'));
    assert.ok(matches('{a', '{a'));
    assert.ok(matches('[a', '[a'));
    assert.ok(matches('{src,{lib,test}/deep}/*.ts', 'test/deep/a.ts'));
    assert.ok(!matches('{src,{lib,test}/deep}/*.ts', 'test/a.ts'));
    assert.ok(matches('v{-2..2}.txt', 'v-1.txt'));
    assert.ok(!matches('v{1..3}.txt', 'v01.txt'));
    assert.ok(matches('v{1..20000}.txt', 'v15000.txt'));
    assert.ok(!matches('v{1..20000}.txt', 'v25000.txt'));
    assert.ok(!matches('[!a].txt', 'x/.txt'));
  });

  test('matches a glob of many stars against a long name in time that grows with the name alone, as the globs of a cloned repository run on the main process', () => {
    const started = performance.now();
    const glob = `${'*a'.repeat(11)}*b`;
    assert.ok(!matches(glob, 'a'.repeat(64)));
    assert.ok(matches(glob, `${'a'.repeat(64)}b`));
    assert.ok(!matches('**a**a**a**a**a**a**b', `${'a/'.repeat(200)}c`));
    assert.ok(performance.now() - started < 1000);
  });

  test('anchors leading-slash globs to the root and treats single-item braces literally per EditorConfig spec', () => {
    assert.ok(matches('/Makefile', 'Makefile'));
    assert.ok(!matches('/Makefile', 'sub/Makefile'));
    assert.ok(matches('/*.js', 'a.js'));
    assert.ok(!matches('/*.js', 'src/a.js'));
    assert.ok(matches('{single}.b', '{single}.b'));
    assert.ok(!matches('{single}.b', 'single.b'));
    assert.ok(matches('{{a,b}}.b', '{a}.b'));
    assert.ok(!matches('{{a,b}}.b', 'a.b'));
  });

  test('lets two stars between slashes or at the start match no folder at all too, as EditorConfig does, so the README beside the .editorconfig was trimmed against its rule', () => {
    assert.ok(matches('**/*.md', 'README.md'));
    assert.ok(matches('**/*.md', 'docs/deep/a.md'));
    assert.ok(matches('/**/*.md', 'README.md'));
    assert.ok(matches('src/**/*.ts', 'src/a.ts'));
    assert.ok(matches('src/**/*.ts', 'src/deep/er/a.ts'));
    assert.ok(matches('{src,test}/**/*.ts', 'test/a.ts'));
    assert.ok(matches('**/src/**/a.ts', 'src/a.ts'));
    assert.ok(!matches('src/**/*.ts', 'srca.ts'));
    assert.ok(!matches('src/**/*.ts', 'other/a.ts'));
    assert.ok(!matches('src**/a.ts', 'srca.ts'));
  });

  test('bounds brace nesting depth and scans unclosed delimiters linearly so hostile .editorconfig globs neither overflow the stack nor freeze the main thread', () => {
    const withinLimit = `${'{'.repeat(31)}{a,b}${'}'.repeat(31)}`;
    assert.strictEqual(
      matches(withinLimit, `${'{'.repeat(31)}a${'}'.repeat(31)}`),
      true,
    );
    const overDepth = `${'{'.repeat(32)}{a,b}${'}'.repeat(32)}`;
    assert.strictEqual(
      matches(overDepth, `${'{'.repeat(32)}a${'}'.repeat(32)}`),
      false,
    );
    assert.strictEqual(matches(overDepth, overDepth), true);

    const deepWithinLength = `${'{'.repeat(1500)}a,b${'}'.repeat(1500)}`;
    assert.ok(deepWithinLength.length <= 4096);
    assert.strictEqual(matches(deepWithinLength, 'a'), false);
    assert.strictEqual(matches(deepWithinLength, deepWithinLength), true);

    const started = performance.now();
    assert.strictEqual(matches('{'.repeat(4000), 'a'), false);
    assert.strictEqual(matches('['.repeat(4000), 'a'), false);
    assert.strictEqual(matches('{'.repeat(5000), 'a'), false);
    assert.ok(performance.now() - started < 200);
  });
});
