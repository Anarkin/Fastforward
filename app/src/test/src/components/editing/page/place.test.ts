import { assert, test } from 'vitest';
import { JSDOM } from 'jsdom';
import {
  placeIn,
  placeMapped,
  stillHeld,
} from '../../../../../components/editing/page/place';
import { ChangeSet, Text } from '@codemirror/state';

test('reads the place scrolled to from the state kept, and nothing from a state without one or with one of other values', () => {
  assert.deepStrictEqual(
    placeIn({ selection: {}, place: { from: 120, offset: 38 } }),
    { from: 120, offset: 38 },
  );
  for (const kept of [
    undefined,
    null,
    'place',
    { selection: {} },
    { place: { from: '120', offset: 38 } },
    { place: { from: 120 } },
    { place: { from: Number.NaN, offset: 0 } },
    { place: { from: -1, offset: 0 } },
  ]) {
    assert.strictEqual(placeIn(kept), undefined);
  }
});

test('moves the place scrolled to with the text typed above it, and keeps it where the text changed below', () => {
  const place = { from: 10, offset: 4 };
  assert.deepStrictEqual(
    placeMapped(place, ChangeSet.of({ from: 2, insert: 'abc' }, 30)),
    { from: 13, offset: 4 },
  );
  assert.deepStrictEqual(
    placeMapped(place, ChangeSet.of({ from: 20, insert: 'abc' }, 30)),
    place,
  );
  assert.deepStrictEqual(
    placeMapped(
      { from: 200, offset: 4 },
      ChangeSet.of({ from: 0, insert: 'x' }, 5),
    ),
    { from: 6, offset: 4 },
  );
});

test('reads how far the text was scrolled sideways from the state kept, as a line longer than the editor came back at its start', () => {
  assert.deepStrictEqual(
    placeIn({ place: { from: 120, offset: 38, left: 240 } }),
    { from: 120, offset: 38, left: 240 },
  );
  for (const left of [0, -5, '240', Number.NaN]) {
    assert.deepStrictEqual(
      placeIn({ place: { from: 120, offset: 38, left } }),
      { from: 120, offset: 38 },
    );
  }
});

test('holds the row a zoom kept while the view stands at its end short of where the row was put, as the end moved up once the rows below were padded anew and the next step of a zoom out started from a row higher up, the editor coming back from it at 234% higher up than it was', () => {
  const { window } = new JSDOM('<!doctype html><div></div>');
  const scrollDOM = window.document.createElement('div');
  let scrollTop = 5976.068359375;
  Object.defineProperties(scrollDOM, {
    scrollTop: { get: () => scrollTop },
    scrollLeft: { value: 0 },
    getBoundingClientRect: { value: () => ({ height: 525.6810913085938 }) },
  });
  const view = { scrollDOM, contentHeight: 6501.74968657786 };
  const doc = Text.of(['text']);
  const kept = {
    view,
    doc,
    row: { from: 29370, share: 0, column: 0 },
    top: 5982.90625,
    wanted: 6024.786545774179,
    left: 0,
  };
  const atEnd = stillHeld(kept, view, doc);
  scrollTop = 5900;
  const scrolledAway = stillHeld(kept, view, doc);
  assert.deepStrictEqual(
    { atEnd, scrolledAway },
    { atEnd: true, scrolledAway: false },
  );
  window.close();
});
