import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  notDrawn,
  tooLarge,
} from '../../../../../components/cells/page/glyphTiles';
import {
  fakePainter,
  metrics,
  padX,
  tileHeight,
  tilesWith,
} from './cellFixtures';

const ground = [17, 17, 17, 1] as const;

const narrow = { cells: 1, centered: false, scale: 1 };

const wide = { cells: 2, centered: true, scale: 1 };

suite('Tiles of the glyphs drawn', () => {
  test('draws a glyph of a style once and finds it again, a letter by its code and any other by its cluster', () => {
    const painter = fakePainter();
    const tiles = tilesWith(painter);
    const style = tiles.style('plain', ground);

    const letter = tiles.ascii(style, 97);
    const other = tiles.glyph(style, '中', '中', wide);

    assert.strictEqual(tiles.ascii(style, 97), letter);
    assert.strictEqual(tiles.known(style, '中'), other);
    assert.strictEqual(tiles.known(style, '文'), undefined);
    assert.deepStrictEqual(
      painter.painted.map(({ shown }) => shown),
      ['a', '中'],
    );
  });

  test('knows a style by its ink and its ground, drawing the glyphs of each apart', () => {
    const painter = fakePainter();
    const tiles = tilesWith(painter);
    const plain = tiles.style('plain', ground);
    const marked = tiles.style('plain', [255, 204, 0, 1]);

    assert.strictEqual(tiles.style('plain', ground), plain);
    assert.notStrictEqual(tiles.ascii(plain, 97), tiles.ascii(marked, 97));
    assert.deepStrictEqual(
      painter.painted.map(({ ground: under }) => under),
      ['rgb(17 17 17)', 'rgb(255 204 0)'],
    );
  });

  test('gives a tile the cells of its glyph and half a cell on either side, the next tile standing right after it, and a glyph of no cell the room of one', () => {
    const painter = fakePainter();
    const tiles = tilesWith(painter);
    const style = tiles.style('plain', ground);

    const letter = tiles.ascii(style, 97);
    const han = tiles.glyph(style, '中', '中', wide);
    const mark = tiles.glyph(style, '́', '́', { ...narrow, cells: 0 });

    assert.deepStrictEqual(
      [letter, han, mark].map((tile) => [
        tiles.us[tile],
        tiles.vs[tile],
        tiles.widths[tile],
        tiles.cells[tile],
      ]),
      [
        [0, 0, metrics.advance + 2 * padX, 1],
        [15, 0, 2 * metrics.advance + 2 * padX, 2],
        [37, 0, metrics.advance + 2 * padX, 0],
      ],
    );
  });

  test('goes on in the next shelf once one is full, handing the full one to the texture first, and the one it is in before a frame is drawn', () => {
    const painter = fakePainter();
    const tiles = tilesWith(painter, 50);
    const style = tiles.style('plain', ground);

    const drawn = [97, 98, 99, 100].map((code) => tiles.ascii(style, code));
    tiles.flush();
    tiles.flush();

    assert.deepStrictEqual(
      drawn.map((tile) => [tiles.us[tile], tiles.vs[tile]]),
      [
        [0, 0],
        [15, 0],
        [30, 0],
        [0, tileHeight],
      ],
    );
    assert.deepStrictEqual(painter.uploaded, [0, tileHeight]);
  });

  test('draws no glyph once the atlas is full, saying so, and starts over when reset, every tile handed out before then stale', () => {
    const painter = fakePainter();
    const tiles = tilesWith(painter, 30);
    const style = tiles.style('plain', ground);
    const fitting = [tiles.ascii(style, 97), tiles.ascii(style, 98)];

    const third = tiles.ascii(style, 99);

    assert.deepStrictEqual(
      [fitting, third, tiles.full],
      [[0, 1], notDrawn, true],
    );

    tiles.reset();

    assert.deepStrictEqual(
      [tiles.full, tiles.generation, tiles.count, tiles.ascii(style, 99)],
      [false, 1, 0, 0],
    );
  });

  test('draws no new glyph past the time a frame has for them, leaving it to the next frame, while those drawn before are still found', () => {
    const painter = fakePainter();
    let now = 0;
    const tiles = tilesWith(painter, 4096, () => now);
    const style = tiles.style('plain', ground);
    tiles.within(2);
    const letter = tiles.ascii(style, 97);
    now = 3;

    assert.strictEqual(tiles.ascii(style, 98), notDrawn);
    assert.strictEqual(tiles.ascii(style, 97), letter);

    tiles.within(2);

    assert.strictEqual(tiles.ascii(style, 98), 1);
  });

  test('keeps the glyphs of one look while those of another are drawn, each ink on each ground a style of its own, as the views of a window share the tiles and a theme switched back to finds its glyphs there', () => {
    const painter = fakePainter();
    const tiles = tilesWith(painter);
    const style = tiles.style('plain', ground);
    const letter = tiles.ascii(style, 97);

    const other = tiles.style('plain', [255, 255, 255, 1]);
    const lettered = tiles.ascii(other, 97);

    assert.notStrictEqual(other, style);
    assert.notStrictEqual(lettered, letter);
    assert.deepStrictEqual(
      [
        tiles.style('plain', ground),
        tiles.ascii(tiles.style('plain', ground), 97),
        tiles.count,
        tiles.generation,
      ],
      [style, letter, 2, 0],
    );
  });

  test('refuses oversized glyphs without corrupting shelf state or marking the atlas full', () => {
    const painter = fakePainter();
    const tiles = tilesWith(painter, 30);
    const style = tiles.style('plain', ground);

    const huge = tiles.glyph(style, 'wide', 'wide', {
      cells: 10,
      centered: false,
      scale: 1,
    });
    assert.strictEqual(huge, tooLarge);
    assert.strictEqual(tiles.full, false);
    assert.strictEqual(painter.painted.length, 0);

    const fitting = tiles.ascii(style, 97);
    assert.strictEqual(fitting, 0);
    assert.strictEqual(tiles.us[fitting], 0);
    assert.strictEqual(tiles.vs[fitting], 0);
  });

  test('caches signs separately from regular text glyphs of the same cluster while returning both in tilesOf', () => {
    const painter = fakePainter();
    const tiles = tilesWith(painter);
    const style = tiles.style('plain', ground);

    const signTile = tiles.sign(style, '→');
    const glyphTile = tiles.glyph(style, '→', '→', wide);

    assert.notStrictEqual(signTile, glyphTile);
    assert.strictEqual(tiles.sign(style, '→'), signTile);
    assert.strictEqual(tiles.known(style, '→'), glyphTile);
    assert.strictEqual(tiles.cells[signTile], 1);
    assert.strictEqual(tiles.cells[glyphTile], 2);
    assert.deepStrictEqual(
      tiles.tilesOf('→').toSorted((a, b) => a - b),
      [signTile, glyphTile],
    );
  });

  test('computes packed effective ink per style and flags color emoji tiles while keeping box-drawing and monochrome symbols unflagged', () => {
    const painter = fakePainter();
    const tiles = tilesWith(painter);
    const blue = tiles.style('rgb(85, 153, 204)', ground);
    const muted = tiles.style('rgba(221, 221, 221, 0.45)', ground);
    const unknown = tiles.style('plain', ground);

    assert.strictEqual(blue.inkPacked, 0xffcc9955);
    assert.strictEqual(muted.inkPacked, 0xff6d6d6d);
    assert.strictEqual(unknown.inkPacked, 0);

    const ascii = tiles.ascii(blue, 65);
    const box = tiles.glyph(blue, '─', '─', narrow);
    const em = tiles.glyph(blue, '—', '—', narrow);
    const block = tiles.glyph(blue, '█', '█', narrow);
    const legacyBlock = tiles.glyph(blue, '\u{1FB00}', '\u{1FB00}', narrow);
    const monoWarn = tiles.glyph(blue, '⚠', '⚠', narrow);
    const emojiPig = tiles.glyph(blue, '🐷', '🐷', wide);
    const emojiCheck = tiles.glyph(blue, '✅', '✅', wide);
    const emojiWarn = tiles.glyph(blue, '⚠️', '⚠️', wide);
    const emojiFlag = tiles.glyph(blue, '🇭🇺', '🇭🇺', wide);
    const emojiKeycap = tiles.glyph(blue, '1️⃣', '1️⃣', wide);
    const emojiPepper = tiles.glyph(blue, '🌶', '🌶', wide);
    const emojiTools = tiles.glyph(blue, '🛠', '🛠', wide);
    const emojiWitness = tiles.glyph(blue, '👁\u200d🗨', '👁\u200d🗨', wide);

    assert.deepStrictEqual(
      [ascii, box, em, block, legacyBlock, monoWarn].map(
        (tile) => tiles.colored[tile],
      ),
      [0, 0, 0, 0, 0, 0],
    );
    assert.deepStrictEqual(
      [
        emojiPig,
        emojiCheck,
        emojiWarn,
        emojiFlag,
        emojiKeycap,
        emojiPepper,
        emojiTools,
        emojiWitness,
      ].map((tile) => tiles.colored[tile]),
      [1, 1, 1, 1, 1, 1, 1, 1],
    );
  });
});
