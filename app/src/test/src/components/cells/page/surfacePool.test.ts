import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { poolOf } from '../../../../../components/cells/page/surfacePool';

function pool() {
  const log: string[] = [];
  let made = 0;
  return {
    log,
    surfaces: poolOf(
      () => `surface ${++made}`,
      (surface) => log.push(`${surface} rested`),
      (surface) => log.push(`${surface} dropped`),
    ),
  };
}

suite('Pool of the surfaces cells are drawn on', () => {
  test('hands the surface a view gave back to the next view, so a tab shown after another draws with the glyphs drawn before', () => {
    const { log, surfaces } = pool();
    const first = surfaces.taken();
    surfaces.givenBack(first);

    assert.strictEqual(surfaces.taken(), first);
    assert.deepStrictEqual(log, ['surface 1 rested']);
  });

  test('makes a surface for a view shown beside another, as a Markdown document shows as many code blocks at once as it has in sight, and keeps one of the two once both are gone', () => {
    const { log, surfaces } = pool();
    const first = surfaces.taken();
    const second = surfaces.taken();

    surfaces.givenBack(first);
    surfaces.givenBack(second);

    assert.notStrictEqual(first, second);
    assert.deepStrictEqual(log, ['surface 1 rested', 'surface 2 dropped']);
    assert.strictEqual(surfaces.taken(), first);
  });

  test('drops any cached spare on dispose and immediately drops surfaces returned afterwards', () => {
    const { log, surfaces } = pool();
    const first = surfaces.taken();
    const second = surfaces.taken();
    surfaces.givenBack(first);
    surfaces.dispose();
    surfaces.givenBack(second);
    assert.deepStrictEqual(log, [
      'surface 1 rested',
      'surface 1 dropped',
      'surface 2 dropped',
    ]);
  });
});
