import type { ChipTexts } from '../../../lib/page/chipTexts';
import {
  indentShownOf,
  type IndentShown,
} from '../../../components/editing/page/indent';
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from 'react';
import { isolateHistory } from '@codemirror/commands';
import {
  ChangeSet,
  Compartment,
  EditorSelection,
  EditorState,
  Prec,
  StateEffect,
} from '@codemirror/state';
import type { EditorSurface } from '../../../components/editing/page/surface';
import { useShell } from '../../../shell/page/store';
import { blanksShown } from '../../../components/editing/page/text';
import { useCellTable } from '../../../lib/page/cellTable';
import {
  countOf,
  findAskOf,
  keptCount,
  type FindAsk,
  type FindCount,
} from '../../../components/editing/page/find';
import { markedSaved } from './saving';
import { endingsChanged, endingsField, endingsSent } from './endings';
import { keptRestored, keptSent } from './undecodedBytes';
import { endingsShownOf, type EndingsShown } from './endingsLabel';
import {
  backTo,
  editorAt,
  placeIn,
  placeMapped,
  placeOf,
  refitAtPlace,
  type EditorPlace,
  type ZoomPlace,
} from '../../../components/editing/page/place';
import { useEditor, useEditorActions } from './store';
import { editedShown } from './state';
import { useShellActions } from '../../../shell/page/store';
import { pageCursorLook } from '../../../lib/page/cursor';
import { focusBack } from '../../../lib/page/viewFocus';
import {
  stateKeepDelay,
  bracketsClosed,
  occurrencesMarked,
  wrappedLines,
  extensionsOf,
  stateOf,
  settingsKept,
  keptJson,
  colorsOf,
  fieldsKept,
} from './setup';
import { statusOf } from '../../../components/editing/page/status';
import { useRezoomed } from '../../../lib/page/zoomKeys';

function keptIndent(
  before: IndentShown | undefined,
  state: EditorState,
): IndentShown {
  const now = indentShownOf(state);
  return before !== undefined &&
    before.indent === now.indent &&
    before.lines === now.lines &&
    before.rules === now.rules
    ? before
    : now;
}

export function useEditorView(
  language: string | undefined,
  fontSize: number | undefined,
  canOpenHttp = language === 'http',
) {
  const tab = useEditor((state) => state.tab);
  const edited = useEditor(editedShown);
  const wordWrap = useShell((state) => state.textView.wordWrap);
  const showWhitespace = useShell((state) => state.textView.showWhitespace);
  const scrolling = useShell((state) => state.scrolling);
  const scrollingNow = useEffectEvent(() => scrolling);
  const closesBrackets = useEditor((state) => state.closeBrackets);
  const marksOccurrences = useShell(
    (state) => state.textView.highlightOccurrences,
  );
  const {
    listenEditor,
    readEdited,
    editText,
    keepEditState,
    saveText,
    keptEditor,
    editorKeeper,
    registerStateFlush,
    keptEditing,
    keepEditing,
    compareVersions,
    viewEdited,
    openHttp,
  } = useEditorActions();
  const { closeTab } = useShellActions();
  const [endingsShown, setEndingsShown] = useState<EndingsShown | undefined>();
  const [indentShown, setIndentShown] = useState<IndentShown | undefined>();
  const [status, setStatus] = useState<ChipTexts>();
  const [findCount, setFindCount] = useState<FindCount>();
  const [findAsk, setFindAsk] = useState<FindAsk>();
  const goingToLine = useEditor(
    (state) =>
      tab !== undefined && state.editings.get(tab)?.goingToLine !== undefined,
  );
  const setGoingToLine = useCallback(
    (going: boolean) => {
      if (tab !== undefined) {
        keepEditing(tab, {
          goingToLine: going
            ? (keptEditing(tab).goingToLine ?? { value: '' })
            : undefined,
        });
      }
    },
    [tab, keptEditing, keepEditing],
  );
  const [lineCount, setLineCount] = useState(0);
  const [states, setStates] = useState(0);
  const table = useCellTable();
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorSurface | undefined>(undefined);
  const wrapping = useRef(new Compartment());
  const blanking = useRef(new Compartment());
  const closing = useRef(new Compartment());
  const occurring = useRef(new Compartment());
  const coloring = useRef(new Compartment());
  const loaded = edited?.version !== undefined;
  const readOnly = edited?.readOnly === true;
  const startingVersion = useEffectEvent(() => edited?.version ?? 0);
  const startingGeneration = useEffectEvent(() => edited?.generation ?? 0);
  const wrapsFirst = useEffectEvent(() => wordWrap);
  const blanksFirst = useEffectEvent(() => showWhitespace);
  const closesFirst = useEffectEvent(() => closesBrackets);
  const marksFirst = useEffectEvent(() => marksOccurrences);
  const colorsFirst = useEffectEvent(() =>
    colorsOf(language, language !== undefined),
  );
  const canOpenHttpNow = useEffectEvent(() => canOpenHttp);

  useEffect(() => {
    if (tab === undefined || !loaded || table === undefined) {
      return undefined;
    }
    const element = host.current;
    if (element === null) {
      return undefined;
    }
    const keepEditor = editorKeeper(tab);
    let focusLeft = keptEditing(tab).focus;
    const focusFirst = () => {
      const root = element.closest('.editor');
      const back =
        root !== null && focusLeft !== undefined && focusBack(root, focusLeft);
      focusLeft = undefined;
      if (!back) {
        shown.focus();
      }
    };
    let version = startingVersion();
    let generation = startingGeneration();
    let place: EditorPlace | undefined;
    let keepTimer: ReturnType<typeof setTimeout> | undefined;
    let flushed = false;
    let applyingSaved = false;
    const keepState = (state: EditorState) => {
      if (shown.awaiting) {
        return;
      }
      flushed = false;
      const keptVersion = version;
      const keptGeneration = generation;
      const keptPlace = place;
      keepEditor({
        state,
        version: keptVersion,
        generation: keptGeneration,
        place: keptPlace,
      });
      clearTimeout(keepTimer);
      keepTimer = setTimeout(
        () =>
          keepEditState(
            tab,
            keptVersion,
            keptJson(state, keptPlace),
            keptGeneration,
          ),
        stateKeepDelay,
      );
    };
    const flushState = (releasing: boolean) => {
      clearTimeout(keepTimer);
      if (shown.awaiting) {
        return;
      }
      if (!settling && shown.scrollDOM.getBoundingClientRect().height > 0) {
        const current = placeOf(shown);
        if (
          place !== undefined ||
          current.from > 0 ||
          current.offset > 0 ||
          (current.left ?? 0) > 0
        ) {
          place = current;
        }
      }
      if (!releasing) {
        keepEditor({ state: shown.state, version, generation, place });
      }
      keepEditState(tab, version, keptJson(shown.state, place), generation);
      flushed = true;
    };
    const extensions = extensionsOf({
      table,
      readOnly,
      wrapping: wrapping.current,
      wordWrap: wrapsFirst(),
      blanking: blanking.current,
      showWhitespace: blanksFirst(),
      closing: closing.current,
      closesBrackets: closesFirst(),
      occurring: occurring.current,
      marksOccurrences: marksFirst(),
      coloring: coloring.current,
      colors: colorsFirst(),
      cursor: pageCursorLook(),
      keys: {
        save: () => {
          if (shown.awaiting) {
            return;
          }
          saveText(tab);
        },
        find: () => setFindAsk(findAskOf(false, shown.state)),
        replace: () => setFindAsk(findAskOf(true, shown.state)),
        goToLine: () => {
          setLineCount(shown.state.doc.lines);
          setGoingToLine(true);
        },
        close: () => closeTab(tab),
        view: () => viewEdited(tab, placeOf(shown).from),
        compare: () => compareVersions(tab),
        openHttp: () => {
          if (!canOpenHttpNow()) {
            return false;
          }
          openHttp(tab, shown.state.selection.main.from);
          return true;
        },
      },
      scrolling: scrollingNow,
      onUpdate: (update) => {
        if (shown.awaiting) {
          return;
        }
        const converted = endingsChanged(update.transactions);
        const restored = keptRestored(update.transactions);
        if (update.docChanged && place !== undefined) {
          place = placeMapped(place, update.changes);
        }
        if (update.docChanged || converted || restored) {
          if (!applyingSaved) {
            const changes: unknown = update.docChanged
              ? update.changes.toJSON()
              : undefined;
            editText(tab, {
              version,
              ...(generation > 0 && { generation }),
              ...(update.docChanged && { changes }),
              ...(converted && {
                endings: endingsSent(update.state.field(endingsField)),
              }),
              ...(restored && { kept: keptSent(update.state) }),
            });
          }
          version += 1;
          setEndingsShown(endingsShownOf(update.state));
        }
        if (update.transactions.some((each) => each.effects.length > 0)) {
          setIndentShown((before) => keptIndent(before, update.state));
        }
        if (update.docChanged || converted || restored || update.selectionSet) {
          keepState(update.state);
        }
        if (update.docChanged || update.selectionSet) {
          setStatus(statusOf(update.state, table));
        }
        const count = countOf(update.state);
        setFindCount((before) => keptCount(before, count));
      },
    });
    const kept = keptEditor(tab);
    const reused =
      kept !== undefined &&
      kept.version === version &&
      (kept.generation ?? 0) === generation;
    let readAgain = reused ? undefined : kept;
    let settling = false;
    let stopSettling = () => {};
    const onScroll = () => {
      if (!settling && !shown.awaiting) {
        place = placeOf(shown);
        keepState(shown.state);
      }
    };
    const mounted = (state: EditorState, back?: EditorPlace) => {
      stopSettling();
      settling = back !== undefined;
      const made = editorAt(element, state, table, back, () => {
        settling = false;
      });
      stopSettling = made.stop;
      made.view.scrollDOM.addEventListener('scroll', onScroll, {
        passive: true,
      });
      view.current = made.view;
      setStates((count) => count + 1);
      setLineCount(made.view.state.doc.lines);
      return made.view;
    };
    const remount = (state: EditorState, back: EditorPlace) => {
      shown.scrollDOM.removeEventListener('scroll', onScroll);
      shown.destroy();
      shown = mounted(state, back);
    };
    if (reused) {
      place = kept.place;
    }
    let shown = reused
      ? mounted(
          kept.state.update({
            effects: StateEffect.reconfigure.of([extensions, fieldsKept]),
          }).state,
          kept.place,
        )
      : mounted(
          EditorState.create({
            extensions: [
              extensions,
              fieldsKept,
              Prec.highest(EditorState.readOnly.of(true)),
              EditorState.transactionFilter.of((transaction) =>
                transaction.docChanged ? [] : transaction,
              ),
            ],
          }),
        );
    setStatus(reused ? statusOf(shown.state, table) : undefined);
    setFindCount(reused ? countOf(shown.state) : undefined);
    setEndingsShown(reused ? endingsShownOf(shown.state) : undefined);
    setIndentShown(reused ? indentShownOf(shown.state) : undefined);
    if (!reused) {
      shown.awaiting = true;
      readEdited(tab);
    }
    const stopFlush = registerStateFlush(tab, flushState);
    const stop = listenEditor((message) => {
      if (message.tab !== tab) {
        return;
      }
      if (message.type === 'textSaved') {
        if (shown.awaiting) {
          return;
        }
        if (message.changes !== undefined) {
          const expectedBase =
            message.version === version + 1 &&
            (message.fromGeneration ?? 0) === generation;
          if (!expectedBase) {
            if (
              version <= message.version - 1 ||
              (message.fromGeneration ?? 0) !== generation
            ) {
              readEdited(tab);
            }
            return;
          }
          const changes = ChangeSet.fromJSON(message.changes);
          if (changes.length !== shown.state.doc.length) {
            readEdited(tab);
            return;
          }
          if (!changes.empty) {
            generation = message.generation ?? generation;
            applyingSaved = true;
            try {
              shown.dispatch(markedSaved(), {
                changes,
                annotations: isolateHistory.of('full'),
              });
            } finally {
              applyingSaved = false;
            }
            setLineCount(shown.state.doc.lines);
          }
        } else if (
          message.version === version &&
          (message.generation ?? 0) === generation
        ) {
          shown.dispatch(markedSaved());
        }
        return;
      }
      if (message.type !== 'editedText') {
        return;
      }
      clearTimeout(keepTimer);
      shown.awaiting = false;
      flushed = false;
      const head = shown.state.selection.main.head;
      version = message.shown.version;
      generation = message.shown.generation ?? 0;
      const keptState =
        message.state === undefined ? undefined : parsedState(message.state);
      const next = settingsKept(
        stateOf(message.shown, keptState, extensions),
        shown.state,
        [
          wrapping.current,
          blanking.current,
          closing.current,
          occurring.current,
          coloring.current,
        ],
      );
      const keptPlace = placeIn(keptState);
      if (message.reloaded === true) {
        const left = settling && place !== undefined ? place : placeOf(shown);
        const clamped: EditorPlace = {
          ...left,
          from: Math.min(left.from, next.doc.length),
        };
        place = clamped;
        shown.setState(next);
        shown.dispatch({
          selection: EditorSelection.cursor(
            Math.min(head, shown.state.doc.length),
          ),
          effects: backTo(shown.state.doc, clamped),
        });
      } else if (message.at !== undefined) {
        const start = next.doc.lineAt(
          Math.min(message.at, next.doc.length),
        ).from;
        place = { from: start, offset: 0 };
        remount(
          next.update({ selection: EditorSelection.cursor(start) }).state,
          place,
        );
        keepState(shown.state);
      } else if (keptPlace !== undefined) {
        place = {
          ...keptPlace,
          from: Math.min(keptPlace.from, next.doc.length),
        };
        remount(next, place);
      } else if (readAgain === undefined) {
        place = undefined;
        shown.setState(next);
      } else {
        const length = next.doc.length;
        const cursor = EditorSelection.cursor(
          Math.min(readAgain.state.selection.main.head, length),
        );
        const left = readAgain.place;
        place =
          left === undefined
            ? undefined
            : { ...left, from: Math.min(left.from, length) };
        const moved = next.update({ selection: cursor }).state;
        if (place === undefined) {
          shown.setState(moved);
        } else {
          remount(moved, place);
        }
      }
      readAgain = undefined;
      keepEditor({ state: shown.state, version, generation, place });
      setEndingsShown(endingsShownOf(shown.state));
      setIndentShown((before) => keptIndent(before, shown.state));
      setStatus(statusOf(shown.state, table));
      setFindCount(countOf(shown.state));
      setLineCount(shown.state.doc.lines);
      setStates((count) => count + 1);
      if (message.reloaded !== true) {
        focusFirst();
      }
    });
    if (reused) {
      focusFirst();
    } else {
      shown.focus();
    }
    return () => {
      stopFlush();
      stop();
      stopSettling();
      clearTimeout(keepTimer);
      shown.scrollDOM.removeEventListener('scroll', onScroll);
      if (!shown.awaiting) {
        keepEditor({ state: shown.state, version, generation, place });
        if (!flushed) {
          keepEditState(tab, version, keptJson(shown.state, place), generation);
        }
      }
      shown.destroy();
      view.current = undefined;
    };
  }, [
    tab,
    loaded,
    table,
    readOnly,
    editText,
    keepEditState,
    editorKeeper,
    registerStateFlush,
    keptEditor,
    keptEditing,
    listenEditor,
    readEdited,
    saveText,
    closeTab,
    viewEdited,
    compareVersions,
    openHttp,
    setGoingToLine,
  ]);

  const zoomPlace = useRef<ZoomPlace>(undefined);
  useRezoomed(fontSize, () => {
    if (view.current !== undefined) {
      refitAtPlace(view.current, zoomPlace);
    }
  });

  useEffect(() => {
    view.current?.dispatch({
      effects: wrapping.current.reconfigure(wrappedLines(wordWrap)),
    });
  }, [wordWrap]);

  useEffect(() => {
    view.current?.dispatch({
      effects: blanking.current.reconfigure(blanksShown.of(showWhitespace)),
    });
  }, [showWhitespace]);

  useEffect(() => {
    view.current?.dispatch({
      effects: closing.current.reconfigure(
        closesBrackets ? bracketsClosed : [],
      ),
    });
  }, [closesBrackets]);

  useEffect(() => {
    view.current?.dispatch({
      effects: occurring.current.reconfigure(
        occurrencesMarked(marksOccurrences),
      ),
    });
  }, [marksOccurrences]);

  useEffect(() => {
    view.current?.dispatch({
      effects: coloring.current.reconfigure(
        colorsOf(language, language !== undefined),
      ),
    });
  }, [language]);

  return {
    host,
    view,
    endingsShown,
    indentShown,
    status,
    findCount,
    findAsk,
    setFindAsk,
    goingToLine,
    setGoingToLine,
    lineCount,
    states,
  };
}

function parsedState(state: string): unknown {
  try {
    return JSON.parse(state);
  } catch {
    return undefined;
  }
}
