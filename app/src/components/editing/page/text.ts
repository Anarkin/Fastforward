import { Facet, type Extension } from '@codemirror/state';
import { type CellTable } from '../../../lib/page/cellTable';
import { editorCells } from './cells';
import { lineBreaks } from './clipboard';
import { colorsShown } from './colors';
import { marksShown } from './cellMarks';
import { endingSignsOf } from '../../../components/cells/page/textPlaces';

export const blanksShown = Facet.define<boolean, boolean>({
  combine: (shown) => shown.some((each) => each),
});

export function appTextLook(table: CellTable): Extension {
  return editorCells(table, (view) => {
    const colors = colorsShown(view);
    const marks = marksShown(view);
    const breaks = view.state.facet(lineBreaks);
    const { doc } = view.state;
    return {
      showWhitespace: view.state.facet(blanksShown),
      colorsOf: colors.rangesOf,
      endingOf: (line) =>
        line.number === doc.lines
          ? undefined
          : endingSignsOf(
              breaks === undefined ? '\n' : breaks.after(view.state, line.to),
            ),
      marks,
      selected: view.state.selection.ranges.filter(
        ({ from, to }) =>
          !marks.some(
            (mark) =>
              mark.current === true && mark.from === from && mark.to === to,
          ),
      ),
      stamp: [doc, colors.stamp, marks, breaks?.stampOf?.(view.state)],
    };
  });
}
