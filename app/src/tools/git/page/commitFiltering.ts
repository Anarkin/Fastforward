import { useEffect, useMemo, useRef, useState } from 'react';
import { columnFocusOf } from '../../../lib/page/columnFocus';
import { plainSearch } from '../../../lib/shared/searchOptions';
import { maxCommitSearchQuery, type CommitInfo } from '../shared/protocol';
import { filteredHistory, filterLimit } from './commitFilter';
import type { CommitHistory } from './commitHistory';
import { useCommitSurroundings } from './crowdedBubbles';
import { foundCommits, hashQuery, searchFound, textQuery } from './commitQuery';
import { commitFilterOf } from './selectors';
import { useGit, useGitActions } from './store';

const noCommits: readonly CommitInfo[] = [];

const noSearch = { commits: noCommits, capped: false };

export function useCommitFilter(asked: number) {
  const root = useGit((state) => state.tab.root);
  const solo = useGit((state) => state.solo);
  const generation = useGit((state) => state.tab.history?.generation);
  const filter = useGit(commitFilterOf);
  const lookup = useGit((state) => state.tab.hashLookup);
  const searched = useGit((state) => state.tab.commitSearch);
  const around = useCommitSurroundings();
  const { filterCommits, lookupHash, searchCommits } = useGitActions();
  const query = filter?.query ?? '';
  const options = filter?.options ?? plainSearch;
  const hash = filter === undefined ? undefined : hashQuery(query);
  const text = filter === undefined ? undefined : textQuery(query);
  const oversizedText =
    text !== undefined && text.length > maxCommitSearchQuery;
  const scope =
    root === undefined
      ? undefined
      : `${root}\0${solo ? '1' : '0'}\0${generation ?? ''}`;
  useEffect(() => {
    if (!hash || scope === undefined) {
      return undefined;
    }
    return lookupHash(hash);
  }, [scope, hash, lookupHash]);
  useEffect(() => {
    if (!text || oversizedText || scope === undefined) {
      return undefined;
    }
    return searchCommits(text, options, filterLimit);
  }, [scope, text, oversizedText, options, searchCommits]);
  const byHash = useMemo(
    () =>
      hash === undefined
        ? noCommits
        : lookup?.query === hash
          ? lookup.result.commits
          : undefined,
    [hash, lookup],
  );
  const byText = useMemo(
    () =>
      text === undefined || oversizedText
        ? noSearch
        : searchFound(text, options, filterLimit, searched),
    [text, oversizedText, searched, options],
  );
  const narrowing = hash !== undefined || text !== undefined;
  const settled = byHash !== undefined && byText !== undefined;
  const found = useMemo(
    () =>
      narrowing && byHash !== undefined && byText !== undefined
        ? foundCommits(byHash, byText.commits)
        : undefined,
    [narrowing, byHash, byText],
  );
  const [kept, setKept] = useState<{
    readonly root: string | undefined;
    readonly commits: readonly CommitInfo[];
  }>();
  useEffect(() => {
    if (!narrowing) {
      setKept(undefined);
    } else if (found !== undefined) {
      setKept({ root, commits: found });
    }
  }, [narrowing, root, found]);
  const keptHere =
    kept !== undefined && kept.root === root ? kept.commits : undefined;
  const listed = narrowing ? (found ?? keptHere) : undefined;
  const history = useMemo<CommitHistory | undefined>(
    () => listed && filteredHistory(listed, around),
    [listed, around],
  );
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (asked > 0) {
      input.current?.focus();
      input.current?.select();
    }
  }, [asked]);
  return {
    filter,
    history,
    found: listed,
    searching: narrowing && !settled,
    capped: byText?.capped === true,
    input,
    toList: () => columnFocusOf(input.current)?.focus(),
    close: () => {
      columnFocusOf(input.current)?.focus();
      filterCommits(undefined);
    },
    onQuery: (next: string) => filterCommits(next),
    onOptions: (next: typeof options) => filterCommits(query, next),
  };
}
