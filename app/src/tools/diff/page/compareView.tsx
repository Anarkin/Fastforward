import { PathMenuButton } from '../../../shell/page/pathMenuButton';
import { ComparedPath } from './comparedPath';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useBinding } from '../../../lib/page/shortcuts';
import type { FileChange } from '../../../lib/shared/changes';
import {
  focusBack,
  useFocusKeeper,
  type KeptFocus,
} from '../../../lib/page/viewFocus';
import { useRestore } from '../../../lib/page/restore';
import { columnFocusAttribute } from '../../../lib/page/columnFocus';
import { diffKeymap } from '../../../components/diff/page/keymap';
import type { LeftOut } from '../../../components/diff/shared/protocol';
import type { DiffFile } from '../../../components/diff/page/diff';
import type { LoadedText } from '../../../components/diff/page/sideTexts';
import { SlicedDiff } from '../../../components/diff/page/slicedDiff';
import { useTextViewSettings } from '../../../shell/page/textViewSettings';
import { useTabZoom } from '../../../shell/page/tabZoom';
import { comparedImageRoute } from '../shared/images';
import { useDiff, useDiffActions, useDiffStore } from './store';
import { languageKeyOf } from './tabView';
import { CompareVersions } from './compareVersions';
import { comparedNotes, noteOf, readAsOf } from './comparedNotes';

const noFiles: readonly FileChange[] = [];
const noLeftOut: readonly LeftOut[] = [];
const noPaths: readonly string[] = [];
const noLargeFiles: ReadonlyMap<string, DiffFile> = new Map();
const noTexts: ReadonlyMap<string, LoadedText> = new Map();
const ignored = () => undefined;

export function CompareView({ tab }: { tab: string }) {
  const [findAsked, setFindAsked] = useState(0);
  useBinding(diffKeymap.find, () => setFindAsked((count) => count + 1));
  const compare = useDiff((state) =>
    state.compare?.tab === tab ? state.compare : undefined,
  );
  const entire = useDiff((state) => state.showEntireFile);
  const texts = useDiff((state) =>
    state.compare?.tab === tab ? state.texts : noTexts,
  );
  const textView = useTextViewSettings();
  const zoom = useTabZoom(tab);
  const store = useDiffStore();
  const { loadTexts, focusOf, keepFocus } = useDiffActions();
  const view = useRef<HTMLDivElement>(null);
  const shownTab = compare?.tab;
  const restoring = useRestore(
    shownTab === undefined ? undefined : focusOf(shownTab),
    () => view.current !== null,
    (kept: KeptFocus) => {
      const container = view.current;
      if (container === null) {
        return false;
      }
      if (kept.name !== 'diff') {
        return focusBack(container, kept);
      }
      const list = container.querySelector<HTMLElement>(
        `[${columnFocusAttribute}]`,
      );
      list?.focus({ preventScroll: true });
      return list !== null && list === document.activeElement;
    },
    { key: shownTab, watch: view },
  );
  useFocusKeeper(view, (focus) => {
    const element = view.current;
    if (
      restoring.current === undefined &&
      element?.contains(element.ownerDocument.activeElement)
    ) {
      keepFocus(tab, focus);
    }
  });
  const origin = useMemo(
    () =>
      shownTab === undefined
        ? undefined
        : { route: comparedImageRoute, root: shownTab, hash: '' },
    [shownTab],
  );
  useEffect(() => {
    if (shownTab !== undefined && focusOf(shownTab) === undefined) {
      view.current
        ?.querySelector<HTMLElement>(`[${columnFocusAttribute}]`)
        ?.focus({ preventScroll: true });
    }
  }, [shownTab, focusOf]);
  const comparedTabSize = compare?.tabSize;
  const tabSizeOfPath = useMemo(
    () => (comparedTabSize === undefined ? undefined : () => comparedTabSize),
    [comparedTabSize],
  );
  const notes = useMemo(
    () => (compare === undefined ? undefined : comparedNotes(compare)),
    [compare],
  );
  return (
    <div className="repository compare-view" ref={view}>
      <div className="columns bars-below compare-columns">
        <SlicedDiff
          store={store}
          textView={textView}
          zoom={zoom}
          root={undefined}
          wholePaths={compare && { old: compare.old, new: compare.new }}
          languageKey={languageKeyOf(tab)}
          scope={tab}
          selection={tab}
          path={compare?.name}
          note={noteOf(compare)}
          readAs={readAsOf(compare)}
          heading={<CompareVersions />}
          loading={compare === undefined}
          files={noFiles}
          patch={compare?.patch ?? ''}
          leftOut={noLeftOut}
          whitespaceOnly={noPaths}
          diffs={compare?.version ?? 0}
          largeFiles={noLargeFiles}
          onLoadFile={ignored}
          texts={texts}
          onLoadTexts={loadTexts}
          fileContent={undefined}
          error={compare?.error}
          entire={entire}
          sizes={compare?.sizes}
          pathMenu={<PathMenuButton />}
          pathRow={
            compare && (
              <ComparedPath
                old={compare.old}
                changed={compare.new}
                notes={notes ?? []}
              />
            )
          }
          origin={origin}
          findAsked={findAsked}
          filter={undefined}
          tabSizeOfPath={tabSizeOfPath}
        />
      </div>
    </div>
  );
}
