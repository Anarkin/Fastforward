import { memo } from 'react';
import {
  markClassOf,
  markPlaceOf,
  marksPlaceOf,
  type ScrollbarMark,
} from './trackMarks';

const Marks = memo(function Marks({
  marks,
  scale,
}: {
  marks: readonly ScrollbarMark[];
  scale: number;
}) {
  return marks.map((mark) => (
    <div
      key={`${mark.kind}:${mark.top}`}
      className={markClassOf(mark)}
      style={markPlaceOf(mark, scale)}
    />
  ));
});

export function ScrollbarMarks({
  marks,
  scale = 1,
  seen,
  marked,
}: {
  marks: readonly ScrollbarMark[];
  scale?: number;
  seen: number;
  marked?: React.Ref<HTMLDivElement>;
}) {
  return (
    <div className="scrollbar-marks" style={marksPlaceOf(seen)} ref={marked}>
      <Marks marks={marks} scale={scale} />
    </div>
  );
}
