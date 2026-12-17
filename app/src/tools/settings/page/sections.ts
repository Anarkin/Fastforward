import { matchesFilter, type Filter } from '../../../lib/shared/filter';
import type { Setting } from '../shared/protocol';
import {
  looseSection,
  partOf,
  parts,
  rowPathOf,
  sectionOf,
  type Part,
} from './paths';
import { same } from './values';

export interface Row {
  readonly path: string;
  readonly settings: readonly Setting[];
}

export interface Section {
  readonly id: string;
  readonly part: Part;
  readonly changed: boolean;
  readonly matched: boolean;
  readonly rows: readonly Row[];
}

export const isChanged = ({ value, usual, problems }: Setting): boolean =>
  problems !== undefined || !same(value, usual);

function rowsOf(settings: readonly Setting[]): readonly Row[] {
  const rows = new Map<string, Setting[]>();
  for (const setting of settings) {
    const path = rowPathOf(setting.path);
    rows.set(path, [...(rows.get(path) ?? []), setting]);
  }
  return [...rows].map(([path, own]) => ({ path, settings: own }));
}

export function sectionsOf(
  settings: readonly Setting[],
  filter: Filter,
  changedOnly: boolean,
  drafted: (path: string) => boolean,
): readonly Section[] {
  const bySection = new Map<string, Setting[]>();
  for (const setting of settings) {
    const id = sectionOf(setting.path);
    bySection.set(id, [...(bySection.get(id) ?? []), setting]);
  }
  const sections = [...bySection].map(([id, all]): Section => {
    const found = rowsOf(all).filter(({ path, settings: own }) =>
      matchesFilter(filter, path, ...own.map((each) => each.path)),
    );
    return {
      id,
      part: partOf(id),
      changed: all.some(isChanged),
      matched: found.length > 0,
      rows: changedOnly
        ? found.filter(({ settings: own }) =>
            own.some((setting) => isChanged(setting) || drafted(setting.path)),
          )
        : found,
    };
  });
  const rankOf = ({ id, part }: Section) =>
    id === looseSection ? -1 : parts.indexOf(part);
  return sections.toSorted((one, other) => rankOf(one) - rankOf(other));
}
