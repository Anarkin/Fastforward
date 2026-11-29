import {
  comparedOf,
  comparisonHeading,
  comparisonLabel,
} from '../../../lib/shared/comparisons';
import { shortHash } from '../../../lib/shared/hashes';
import { workingTreeHash, type ChangeArea } from '../shared/protocol';
import { strings } from '../../../lib/shared/strings';
import { named, type Sentence } from '../../../lib/shared/sentences';
import {
  bullet,
  hinted,
  type ChipTexts,
  type HintedChip,
} from '../../../lib/page/chipTexts';

export function filesTitle(selection: string | undefined): string {
  if (selection === undefined) {
    return strings.files.title;
  }
  const compared = comparedOf(selection);
  if (compared) {
    return comparisonLabel(compared);
  }
  return selection === workingTreeHash ? '' : shortHash(selection);
}

function filesHeading(selection: string | undefined): Sentence {
  if (selection === undefined) {
    return strings.files.title;
  }
  const compared = comparedOf(selection);
  if (compared) {
    return comparisonHeading(compared);
  }
  return selection === workingTreeHash ? '' : [named(shortHash(selection))];
}

export function filesStatus(
  selection: string | undefined,
  counted: HintedChip | undefined,
): ChipTexts | undefined {
  const heading = selection === undefined ? '' : filesHeading(selection);
  const hint =
    selection !== undefined && comparedOf(selection)
      ? strings.files.comparedHint
      : strings.files.commitHint;
  const parts = [
    ...(counted === undefined ? [] : [bullet, counted]),
    ...(heading.length > 0 ? [bullet, hinted(heading, hint)] : []),
  ];
  return parts.length === 0 ? undefined : parts;
}

export function noChangesText(
  selection: string | undefined,
  error: Sentence | undefined,
): string | undefined {
  if (selection === undefined || error !== undefined) {
    return undefined;
  }
  return comparedOf(selection)
    ? strings.files.noDifferences
    : strings.files.noChanges;
}

export function headerTitle(area: ChangeArea | undefined): string {
  return area === undefined
    ? strings.files.allChanges
    : area === 'staged'
      ? strings.files.staged
      : strings.files.unstaged;
}
