import { type Side } from '../shared/sides';
import { type Row } from './listing';
import { readingKey } from './received';
import { useCommander } from './store';
import { StatusLine } from '../../../lib/page/statusLine';
import { Chips } from '../../../lib/page/chips';
import { namedFile } from '../../../lib/shared/sentences';
import { useShownAfter } from '../../../lib/page/shownAfter';
import { selectedPathOf, goesOn } from './sideStatus';
import { strings } from '../../../lib/shared/strings';

export function PaneStatus({
  side,
  selected,
}: {
  side: Side;
  selected: Row | undefined;
}) {
  const told = useCommander((state) =>
    state.readingSides.has(readingKey(state.view.tab, side)),
  );
  const going = useCommander((state) => goesOn(state.view.panes[side]));
  const path = useCommander((state) =>
    selectedPathOf(state.view.panes[side], selected, state.view.platform),
  );
  const reading = useShownAfter(going) || told;
  const space = useCommander((state) => state.view.spaces[side]);
  const skippedOnline = useCommander(
    (state) => state.view.panes[side]?.search?.progress.skippedOnline ?? 0,
  );
  const first =
    space === undefined
      ? []
      : [strings.commander.driveSpace(space.free, space.total)];
  if (reading) {
    return (
      <StatusLine announced>
        <Chips chips={[...first, strings.common.reading]} />
      </StatusLine>
    );
  }
  const chips = [
    ...first,
    ...(skippedOnline > 0
      ? [strings.commander.searchSkippedOnline(skippedOnline)]
      : []),
    ...(path === undefined ? [] : [[namedFile(path)]]),
  ];
  return chips.length === 0 ? null : (
    <StatusLine>
      <Chips chips={chips} />
    </StatusLine>
  );
}
