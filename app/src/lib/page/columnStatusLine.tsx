import { useState } from 'react';
import { StatusLine } from './statusLine';
import { useShownAfter } from './shownAfter';
import { Chips } from './chips';
import type { ChipTexts } from './chipTexts';
import { strings } from '../shared/strings';

const keyOf = (said: ChipTexts | undefined) =>
  said === undefined ? undefined : JSON.stringify(said);

export function ColumnStatus({
  loading,
  children,
}: {
  loading: boolean;
  children: ChipTexts | undefined;
}) {
  const reading = useShownAfter(loading);
  const [said, setSaid] = useState(loading ? undefined : children);
  if (!loading && keyOf(said) !== keyOf(children)) {
    setSaid(children);
  }
  if (loading && reading) {
    return (
      <StatusLine announced>
        <Chips chips={[strings.common.reading]} />
      </StatusLine>
    );
  }
  const shown = loading ? said : children;
  return shown === undefined || shown.length === 0 ? (
    <StatusLine empty />
  ) : (
    <StatusLine>
      <Chips chips={shown} />
    </StatusLine>
  );
}
