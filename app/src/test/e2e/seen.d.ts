import type { SeenGlyph, SeenRow } from '../../components/cells/page/seen';
import type { TextContext } from '../../lib/page/textContext';
import type { SeenBoard } from '../../tools/canvas/page/surface';
import type { SeenLine } from '../../tools/commander/page/lineRecords';
import type { SeenInks } from '../../tools/commander/page/paneLooks';
import type { SeenTile } from '../../tools/commander/page/tileRecords';
import type { SeenCommit } from '../../tools/git/page/commitHits';
import type { SeenText } from '../../tools/git/page/commitRecords';
import type { SeenFile } from '../../tools/git/page/fileHits';
import type { SeenShape } from '../../tools/git/page/graphSeen';
import type { SeenScreen } from '../../tools/terminal/page/seen';

declare global {
  interface HTMLElement {
    editContext?: TextContext | null;
    seenRows?: (() => readonly SeenRow[]) | undefined;
    seenPlaces?:
      | ((row: number) => readonly (readonly [at: number, column: number])[])
      | undefined;
    seenGlyphs?: ((cluster: string) => readonly SeenGlyph[]) | undefined;
    seenDots?: (() => readonly SeenGlyph[]) | undefined;
    seenBoard?: (() => SeenBoard) | undefined;
    seenLines?: (() => readonly SeenLine[]) | undefined;
    seenInks?: ((classes: string) => SeenInks) | undefined;
    seenTiles?: (() => readonly SeenTile[]) | undefined;
    seenCommits?: (() => readonly SeenCommit[]) | undefined;
    seenShapes?: (() => readonly SeenShape[]) | undefined;
    seenTexts?: (() => readonly SeenText[]) | undefined;
    seenFiles?: (() => readonly SeenFile[]) | undefined;
    seenScreen?: (() => SeenScreen | undefined) | undefined;
  }
}
