import { layoutUnits } from '../../../lib/page/pixelBoxes';
import {
  offsetOf,
  runPadding,
  type RunAtlas,
  type RunStyle,
} from '../../../components/cells/page/runAtlas';
import {
  cssOf,
  over,
  packedOf,
  type Rgba,
} from '../../../components/cells/page/cellColors';
import {
  ellipsis,
  fitted,
  tileInkOf,
} from '../../../components/cells/page/runText';
import type { FindRange } from '../../../lib/shared/textMatches';
import type { GraphRow } from '../shared/protocol';
import {
  bobAt,
  bubbleFontOf,
  paintBubble,
  type BubbleLooks,
} from './bubbleCanvas';
import { inLines } from './bubbleLines';
import { shapeKey } from './bubbleLooks';
import { piecesOf } from './canvasText';
import type { RowHit, SeenCommit } from './commitHits';
import type { Looks } from './commitListLooks';
import type { RowLook } from './commitLooks';
import type { RecordedRow } from './commitRecords';
import { laneMiddle } from './graphShapes';

export interface GraphPlace {
  readonly top: number;
  readonly height: number;
}

export interface CommitPaintContext {
  readonly runs: RunAtlas;
  readonly looks: Looks;
  readonly bubbleLooks: BubbleLooks | undefined;
  readonly width: number;
  readonly pixelWidth: number;
  readonly line: number;
  readonly scale: number;
  readonly tileHeight: number;
  readonly fontScale: number;
  readonly hairline: number;
  readonly now: number;
}

export interface CommitRowInput {
  readonly index: number;
  readonly place: GraphPlace;
  readonly look: RowLook | undefined;
  readonly indent: number;
  readonly graphRow: GraphRow | undefined;
  readonly hovered: boolean;
  readonly hoveredAction: string | undefined;
}

const noMarks: readonly FindRange[] = [];

const rowPadding = 8;

const lineGap = 6;

const compareBar = 3;

const bubbleInset = 6;

const bubbleGap = 4;

const mergeReach = 8;

export function visibleRowRange(
  shown: readonly number[],
  placeOf: (index: number) => GraphPlace | undefined,
  origin: number,
  end: number,
): readonly [first: number, last: number] {
  const lowest = Math.min(...shown);
  const highest = Math.max(...shown);
  const bottomOf = (index: number) => {
    const place = placeOf(index);
    return place === undefined ? -Infinity : place.top + place.height;
  };
  let first = lowest;
  while (first < highest && bottomOf(first) <= origin) {
    first++;
  }
  let last = highest;
  while (last > first && (placeOf(last)?.top ?? Infinity) >= end) {
    last--;
  }
  return [first, last];
}

function styleOf(
  looks: Looks,
  scale: number,
  font: string,
  ink: string,
  ground: Rgba,
  top: number,
  spacing = 0,
): RunStyle {
  const baseline =
    Math.round((top + looks.baseline) * scale) - Math.round(top * scale);
  return {
    key: `${font}|${ink}|${ground.join(',')}|${baseline}|${spacing}`,
    font,
    ink,
    ground: cssOf(ground),
    baseline,
    ...(spacing !== 0 && { spacing }),
  };
}

function drawTextRun(
  context: CommitPaintContext,
  record: RecordedRow,
  run: string,
  font: string,
  ink: string,
  x: number,
  top: number,
  ground: Rgba,
  marks: readonly FindRange[] = noMarks,
  spacing = 0,
): void {
  if (run === '') {
    return;
  }
  const { runs, looks, scale, tileHeight } = context;
  const shownLength =
    run.endsWith(ellipsis) && marks.length > 0
      ? run.length - ellipsis.length
      : run.length;
  const pieces = piecesOf(run, marks, shownLength);
  const tileTop = Math.round(top * scale);
  for (const piece of pieces) {
    const from =
      x * scale +
      (piece.start === 0
        ? 0
        : runs.measure(run.slice(0, piece.start), font, spacing));
    const pieceGround = piece.marked ? looks.markGround : ground;
    if (piece.marked) {
      const markLeft = Math.round(from);
      record.rects.push(
        markLeft,
        Math.round((top + looks.markTop) * scale),
        Math.round(from + runs.measure(piece.text, font, spacing)) - markLeft,
        Math.round((top + looks.markTop + looks.markHeight) * scale) -
          Math.round((top + looks.markTop) * scale),
        packedOf(looks.markGround),
      );
    }
    const tile = runs.tile(
      piece.text,
      styleOf(
        looks,
        scale,
        font,
        piece.marked ? looks.markInk : ink,
        pieceGround,
        top,
        spacing,
      ),
      offsetOf(from),
    );
    if (tile !== undefined) {
      const pieceInk = piece.marked ? looks.markInk : ink;
      record.tiles.push(
        Math.floor(from) - runPadding,
        tileTop,
        tile.u,
        tile.v,
        tile.width,
        tileHeight,
        packedOf(pieceGround),
        tileInkOf(piece.text, pieceInk, pieceGround),
      );
    }
  }
  record.texts.push({ text: run, x, y: top });
}

function drawBubbles(
  context: CommitPaintContext,
  record: RecordedRow,
  look: Extract<RowLook, { kind: 'commit' }>,
  rowTop: number,
  indent: number,
  room: number,
  ground: Rgba,
  hoveredHere: string | undefined,
): void {
  const {
    runs,
    looks,
    bubbleLooks,
    line,
    scale,
    tileHeight,
    fontScale,
    hairline,
    now,
  } = context;
  if (bubbleLooks === undefined) {
    return;
  }
  let counted = 0;
  const most = room + bubbleInset;
  const clipRight = Math.round((indent + room) * scale);
  const lines = look.lines ?? [look.bubbles.length];
  inLines(look.bubbles, lines).forEach((onLine, lineAt) => {
    const lineTop = rowTop + (2 + lineAt) * line;
    const top = lineTop + 1;
    const tileTop = Math.round(lineTop * scale);
    let left = indent - bubbleInset;
    for (const { look: bubble, checkedOut, running } of onLine) {
      const at = counted++;
      const geometry = bubbleLooks.geometries.get(shapeKey(bubble));
      if (geometry === undefined) {
        continue;
      }
      const bubbleFont = bubbleFontOf(geometry, fontScale);
      const bubbleSpacing = geometry.spacing * fontScale;
      let shownText = bubble.text;
      let textWidth =
        Math.ceil(
          (runs.measure(shownText, bubbleFont, bubbleSpacing) / scale) *
            layoutUnits,
        ) / layoutUnits;
      if (geometry.width + textWidth > most) {
        shownText = fitted(
          runs,
          bubble.text,
          bubbleFont,
          (most - geometry.width) * scale,
          bubbleSpacing,
        );
        textWidth = most - geometry.width;
      }
      const bubbleWidth = geometry.width + textWidth;
      const tileLeft = Math.round(left * scale);
      const tileWidth =
        Math.min(Math.round((left + bubbleWidth) * scale), clipRight) -
        tileLeft;
      const painted = {
        look: bubble,
        checkedOut,
        text: shownText,
        textWidth,
        width: bubbleWidth,
        geometry,
        hovered: bubble.actions.find(
          (action) => hoveredHere === `${at}:${action.key}`,
        )?.key,
        running,
        bob: running.length > 0 ? bobAt(now, false) : 0,
      };
      record.animated ||= running.length > 0;
      const tile = runs.painted(
        JSON.stringify([
          'bubble',
          bubble,
          checkedOut,
          painted.hovered,
          running,
          painted.bob,
          shownText,
          tileWidth,
          offsetOf(left * scale),
          offsetOf(lineTop * scale),
          ground,
          scale,
        ]),
        tileWidth,
        cssOf(ground),
        (canvasContext) =>
          paintBubble(canvasContext, painted, bubbleLooks, {
            textScale: looks.textScale,
            left,
            top,
            tileLeft,
            tileTop,
            scale,
            hairline,
          }),
      );
      if (tile !== undefined) {
        record.tiles.push(
          tileLeft,
          tileTop,
          tile.u,
          tile.v,
          tile.width,
          tileHeight,
          packedOf(ground),
          0,
        );
        record.texts.push({ text: shownText, x: left, y: lineTop });
      }
      const shift = bubbleWidth - geometry.width;
      record.bubbles.push({
        left,
        top,
        width: Math.min(bubbleWidth, clipRight / scale - left),
        height: geometry.height,
        bubble: { look: bubble, checkedOut, running },
        cut: shownText !== bubble.text,
        actions: bubble.actions.flatMap((action, place) => {
          const button = geometry.actionBoxes[place];
          return button === undefined
            ? []
            : [
                {
                  key: action.key,
                  left: left + button.left + shift,
                  top: top + button.top,
                  width: button.width,
                  height: Math.min(button.height, geometry.height),
                },
              ];
        }),
      });
      left += bubbleWidth + bubbleGap;
    }
  });
}

export function recordCommitRow(
  context: CommitPaintContext,
  record: RecordedRow,
  input: CommitRowInput,
): void {
  const {
    runs,
    looks,
    bubbleLooks,
    width,
    pixelWidth,
    line,
    scale,
    fontScale,
  } = context;
  const { index, place, look, indent, graphRow, hovered, hoveredAction } =
    input;
  const top = Math.round(place.top * scale);
  const height = Math.round(place.height * scale);
  const chosen =
    look !== undefined && look.kind !== 'placeholder' && look.selected;
  const ground = chosen
    ? looks.selected
    : hovered && look?.kind !== 'placeholder'
      ? over(looks.ground, looks.hover)
      : looks.ground;
  record.rects.push(0, top, pixelWidth, height, packedOf(ground));
  if (look === undefined) {
    return;
  }
  if (look.kind !== 'placeholder' && look.compareFrom) {
    record.rects.push(
      0,
      top,
      Math.round(compareBar * scale),
      height,
      packedOf(looks.focus),
    );
  }
  const room = width - indent - rowPadding;
  const merge =
    graphRow?.merge === undefined
      ? undefined
      : {
          left: (laneMiddle(graphRow.lane, scale) - mergeReach * scale) / scale,
          top: place.top + line / 2 - mergeReach,
          width: 2 * mergeReach,
          height: 2 * mergeReach,
        };
  const rowHit = (): RowHit => ({
    index,
    top: place.top,
    height: place.height,
    subjectLeft: indent,
    lineWidth: room,
    bubbles: record.bubbles,
    merge,
  });
  record.hit = rowHit();
  if (look.kind === 'placeholder') {
    const barHeight = 0.7 * looks.size * scale;
    for (const [onLine, share] of [
      [0, 0.7],
      [1, 0.35],
    ] as const) {
      record.bars.push({
        kind: 'rounded',
        x: indent * scale,
        y: top + (onLine * line + line / 2) * scale - barHeight / 2,
        width: room * share * scale,
        height: barHeight,
        radius: looks.barRadius * scale,
        fill: looks.bar,
      });
    }
    return;
  }
  const fontOf = (weight: string) =>
    `${weight} ${looks.size * fontScale}px ${looks.family}`;
  if (look.kind === 'workingTree') {
    const font = fontOf(looks.weight);
    const ink = look.empty ? looks.emptyWorkingTree : looks.mutedWorkingTree;
    const shownText = fitted(runs, look.text, font, room * scale);
    drawTextRun(
      context,
      record,
      shownText,
      font,
      ink,
      indent,
      place.top,
      ground,
    );
    record.hit = rowHit();
    return;
  }
  const subjectFont = fontOf(look.checkedOut ? looks.bold : looks.weight);
  const subject = fitted(runs, look.subject, subjectFont, room * scale);
  drawTextRun(
    context,
    record,
    subject,
    subjectFont,
    looks.ink,
    indent,
    place.top,
    ground,
    look.marks?.subject,
  );
  record.hit = rowHit();
  const font = fontOf(looks.weight);
  const dateFont = `${looks.weight} ${looks.dateSize * fontScale}px ${looks.dateFamily}`;
  const dateSpacing = looks.dateSpacing * fontScale;
  const dateWidth = runs.measure(look.date, dateFont, dateSpacing) / scale;
  drawTextRun(
    context,
    record,
    fitted(runs, look.author, font, (room - dateWidth - lineGap) * scale),
    font,
    looks.muted,
    indent,
    place.top + line,
    ground,
    look.marks?.author,
  );
  drawTextRun(
    context,
    record,
    look.date,
    dateFont,
    looks.muted,
    width - rowPadding - dateWidth,
    place.top + line,
    ground,
    noMarks,
    dateSpacing,
  );
  if (bubbleLooks !== undefined && look.bubbles.length > 0) {
    drawBubbles(
      context,
      record,
      look,
      place.top,
      indent,
      room,
      ground,
      hovered ? hoveredAction : undefined,
    );
  }
}

export function seenCommitsOf(
  element: HTMLElement,
  rowHits: readonly RowHit[],
  lookOf: (index: number) => RowLook | undefined,
  hovered: number | undefined,
  line: number,
): SeenCommit[] {
  const box = element.parentElement?.getBoundingClientRect();
  const left = box?.left ?? 0;
  const top = box?.top ?? 0;
  return rowHits.map((hit) => {
    const look = lookOf(hit.index);
    const told = look?.kind === 'placeholder' ? undefined : look;
    return {
      index: hit.index,
      kind: look?.kind,
      subject:
        told?.kind === 'commit'
          ? told.subject
          : told?.kind === 'workingTree'
            ? told.text
            : undefined,
      author: told?.kind === 'commit' ? told.author : undefined,
      date: told?.kind === 'commit' ? told.date : undefined,
      selected: told?.selected ?? false,
      compareFrom: told?.compareFrom ?? false,
      checkedOut: told?.kind === 'commit' && told.checkedOut,
      hovered: hit.index === hovered,
      left,
      top: top + hit.top,
      width: box?.width ?? 0,
      height: hit.height,
      subjectLeft: left + hit.subjectLeft,
      line,
      bubbles: hit.bubbles.map((bubble) => ({
        text: bubble.bubble.look.text,
        kind: bubble.bubble.look.kind,
        checkedOut: bubble.bubble.checkedOut,
        left: left + bubble.left,
        top: top + bubble.top,
        width: bubble.width,
        height: bubble.height,
        actions: bubble.actions.map((action) => ({
          key: action.key,
          left: left + action.left,
          top: top + action.top,
          width: action.width,
          height: action.height,
        })),
      })),
    };
  });
}
