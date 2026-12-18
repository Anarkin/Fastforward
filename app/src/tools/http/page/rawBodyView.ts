import { closeBrackets } from '@codemirror/autocomplete';
import { history, historyField } from '@codemirror/commands';
import {
  Compartment,
  EditorState,
  StateEffect,
  Text,
  type Extension,
} from '@codemirror/state';
import { useEffect, useEffectEvent, useRef } from 'react';
import { syntaxColors } from '../../../components/editing/page/colors';
import { editorKeys } from '../../../components/editing/page/commands';
import { commentsOf } from '../../../components/editing/page/comments';
import {
  countOf,
  editorFind,
  find as applyFindQuery,
  findAskOf,
  findNearest,
  keptCount,
  type FindBarControls,
  type FindCount,
  type FindQuery,
} from '../../../components/editing/page/find';
import { findTicks } from '../../../components/editing/page/findTicks';
import { indentionOf } from '../../../components/editing/page/indent';
import { editingKeymap } from '../../../components/editing/page/keymap';
import { editorOccurrences } from '../../../components/editing/page/occurrences';
import {
  editorAt,
  placeMapped,
  placeOf,
  refitAtPlace,
  type EditorPlace,
  type ZoomPlace,
} from '../../../components/editing/page/place';
import { rowScrolling } from '../../../components/editing/page/scroll';
import { appSelection } from '../../../components/editing/page/selection';
import {
  EditorSurface,
  linesWrapped,
  surfaceUpdated,
} from '../../../components/editing/page/surface';
import {
  statusOf,
  utf8ByteLength,
} from '../../../components/editing/page/status';
import {
  appTextLook,
  blanksShown,
} from '../../../components/editing/page/text';
import { textInput } from '../../../components/editing/page/textInput';
import { bracketsClose } from '../../../components/editing/page/typed';
import { colorer } from '../../../components/syntax/page/colorer';
import { maxColoredBytes } from '../../../components/syntax/shared/colorLimit';
import { useCellTable } from '../../../lib/page/cellTable';
import { pageCursorLook } from '../../../lib/page/cursor';
import { keyPressed } from '../../../lib/page/shortcuts';
import { focusNameAttribute } from '../../../lib/page/viewFocus';
import { useRezoomed } from '../../../lib/page/zoomKeys';
import { isRecord, ownPropertyOf } from '../../../lib/shared/objects';
import { sameSearchOptions } from '../../../lib/shared/searchOptions';
import { strings } from '../../../lib/shared/strings';
import { useShell, useShellActions } from '../../../shell/page/store';
import { formatJsonLossless } from '../shared/jsonFormat';
import type { RawFormat } from '../shared/model';
import {
  maxEditorStateJsonChars,
  type RawEditorState,
} from '../shared/protocol';
import { shownDraft, shownUiView } from './state';
import { useHttp, useHttpActions } from './store';

function grammarForRawFormat(format: RawFormat): string | undefined {
  switch (format) {
    case 'json':
      return 'json';
    case 'xml':
      return 'xml';
    case 'graphql':
      return 'graphql';
    case 'html':
      return 'html';
    case 'text':
      return undefined;
    default:
      return format satisfies never;
  }
}

function colorsExtension(
  format: RawFormat,
  highlightSyntax: boolean,
): Extension {
  const language = grammarForRawFormat(format);
  return [
    highlightSyntax ? syntaxColors(language, colorer, maxColoredBytes) : [],
    commentsOf(language),
  ];
}

function normalizeLf(value: string): string {
  return value.includes('\r')
    ? value.replaceAll('\r\n', '\n').replaceAll('\r', '\n')
    : value;
}

function serializeRawEditor(
  state: EditorState,
  place: EditorPlace | undefined,
): RawEditorState | undefined {
  let stateJson: string | undefined;
  try {
    const json: unknown = state.toJSON({ history: historyField });
    if (isRecord(json)) {
      const serialized = JSON.stringify({
        selection: ownPropertyOf(json, 'selection'),
        history: ownPropertyOf(json, 'history'),
      });
      if (serialized.length <= maxEditorStateJsonChars) {
        stateJson = serialized;
      }
    }
  } catch {
    stateJson = undefined;
  }
  if (stateJson === undefined && place === undefined) {
    return undefined;
  }
  return {
    ...(stateJson !== undefined && { stateJson }),
    ...(place !== undefined && {
      scrollTop: place.from,
      ...(place.offset > 0 && { scrollOffset: place.offset }),
      ...(place.left !== undefined && { scrollLeft: place.left }),
    }),
  };
}

export function useRawBodyEditor(fontSize: number | undefined) {
  const tab = useHttp((state) => state.tab);
  const rawFormat = useHttp(
    (state) => shownDraft(state)?.body.rawFormat ?? 'json',
  );
  const rawText = useHttp((state) => shownDraft(state)?.rawText ?? '');
  const bodyFinding = useHttp((state) => shownUiView(state).bodyFinding);
  const bodyReplacing = useHttp((state) => shownUiView(state).bodyReplacing);
  const bodyQuery = useHttp((state) => shownUiView(state).bodyQuery);
  const bodyOptions = useHttp((state) => shownUiView(state).bodyOptions);
  const bodyReplacement = useHttp(
    (state) => shownUiView(state).bodyReplacement,
  );
  const findCount = useHttp((state) => state.bodyFindCount);
  const findAsks = useHttp((state) =>
    state.tab !== undefined && state.bodyFindAsks?.tab === state.tab
      ? state.bodyFindAsks.count
      : 0,
  );
  const formatAsks = useHttp((state) => state.bodyFormatAsks);
  const autoCloseBrackets = useHttp((state) => state.closeBrackets);

  const wordWrap = useShell((state) => state.textView.wordWrap);
  const showWhitespace = useShell((state) => state.textView.showWhitespace);
  const highlightSyntax = useShell((state) => state.textView.highlightSyntax);
  const marksOccurrences = useShell(
    (state) => state.textView.highlightOccurrences,
  );
  const scrolling = useShell((state) => state.scrolling);
  const { receive: receiveShell } = useShellActions();
  const scrollingNow = useEffectEvent(() => scrolling);

  const {
    updateRawBody,
    updateUi,
    askBodyFind,
    setBodyStatus,
    setBodyFindCount,
    heldBodyEditor,
    holdBodyEditor,
    rawEditorOf,
    registerBodyFlush,
  } = useHttpActions();

  const table = useCellTable();
  const host = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<EditorSurface | undefined>(undefined);
  const findInput = useRef<HTMLInputElement>(null);
  const zoomHeld = useRef<ZoomPlace | undefined>(undefined);
  const handledFindAsks = useRef(findAsks);
  const handledFormat = useRef(formatAsks);
  const lastSyncedText = useRef<string | undefined>(undefined);
  const appliedFind = useRef<{
    readonly finding: boolean;
    readonly query: string;
    readonly options: FindQuery['options'];
  }>({ finding: false, query: '', options: bodyOptions });
  const wrapping = useRef(new Compartment());
  const blanking = useRef(new Compartment());
  const occurring = useRef(new Compartment());
  const coloring = useRef(new Compartment());
  const closingBrackets = useRef(new Compartment());

  const appliedCompartments = useRef<{
    rawFormat: RawFormat;
    highlightSyntax: boolean;
    wordWrap: boolean;
    showWhitespace: boolean;
    marksOccurrences: boolean;
    closeBrackets: boolean;
  }>({
    rawFormat,
    highlightSyntax,
    wordWrap,
    showWhitespace,
    marksOccurrences,
    closeBrackets: autoCloseBrackets,
  });

  const initialText = useEffectEvent(() => rawText);
  const initialFormat = useEffectEvent(() => rawFormat);
  const initialWrap = useEffectEvent(() => wordWrap);
  const initialWhitespace = useEffectEvent(() => showWhitespace);
  const initialSyntax = useEffectEvent(() => highlightSyntax);
  const initialOccurrences = useEffectEvent(() => marksOccurrences);
  const initialCloseBrackets = useEffectEvent(() => autoCloseBrackets);
  const currentFinding = useEffectEvent(() => bodyFinding);
  const initialFindQuery = useEffectEvent((): FindQuery => ({
    text: bodyQuery,
    options: bodyOptions,
  }));

  useEffect(() => {
    const element = host.current;
    if (tab === undefined || table === undefined || element === null) {
      return undefined;
    }
    let syncTimer: ReturnType<typeof setTimeout> | undefined;
    let lastCount: FindCount | undefined;
    let dirty = false;

    const startFormat = initialFormat();
    const startSyntax = initialSyntax();
    const startWrap = initialWrap();
    const startWhitespace = initialWhitespace();
    const startOccurrences = initialOccurrences();
    const startCloseBrackets = initialCloseBrackets();
    appliedCompartments.current = {
      rawFormat: startFormat,
      highlightSyntax: startSyntax,
      wordWrap: startWrap,
      showWhitespace: startWhitespace,
      marksOccurrences: startOccurrences,
      closeBrackets: startCloseBrackets,
    };
    const docText = normalizeLf(initialText());
    const held = heldBodyEditor(tab);
    const saved = rawEditorOf(tab);
    const restoredPlace: EditorPlace | undefined =
      held?.place ??
      (saved?.scrollTop !== undefined
        ? {
            from: saved.scrollTop,
            offset: saved.scrollOffset ?? 0,
            ...(saved.scrollLeft !== undefined && { left: saved.scrollLeft }),
          }
        : undefined);
    let place: EditorPlace | undefined = restoredPlace;
    let settling = restoredPlace !== undefined;

    const syncLater = () => {
      dirty = true;
      clearTimeout(syncTimer);
      syncTimer = setTimeout(() => {
        dirty = false;
        const synced = surface.state.doc.toString();
        lastSyncedText.current = synced;
        updateRawBody(tab, synced, serializeRawEditor(surface.state, place));
      }, 120);
    };

    const extensions: Extension = [
      coloring.current.of(colorsExtension(startFormat, startSyntax)),
      appTextLook(table),
      appSelection(editingKeymap.rowEnd, pageCursorLook()),
      history(),
      editorFind,
      findTicks,
      occurring.current.of(startOccurrences ? editorOccurrences : []),
      wrapping.current.of(startWrap ? linesWrapped.of(true) : []),
      blanking.current.of(blanksShown.of(startWhitespace)),
      closeBrackets(),
      closingBrackets.current.of(bracketsClose.of(startCloseBrackets)),
      indentionOf(Text.of(docText.split('\n')), { indent: '  ' }),
      editorKeys({
        find: () => {
          const ask = findAskOf(false, surface.state)(undefined);
          if (ask.selected !== '' && !ask.selected.includes('\n')) {
            updateUi({ bodyQuery: ask.selected });
          }
          askBodyFind(false);
        },
        replace: () => {
          const ask = findAskOf(true, surface.state)(undefined);
          if (ask.selected !== '' && !ask.selected.includes('\n')) {
            updateUi({ bodyQuery: ask.selected });
          }
          askBodyFind(true);
        },
        onKeyDown: (event) => {
          if (
            keyPressed(editingKeymap.singleCursor, event) !== undefined &&
            currentFinding()
          ) {
            updateUi({ bodyFinding: false, bodyReplacing: false });
            return true;
          }
          return false;
        },
      }),
      rowScrolling(scrollingNow),
      textInput,
      surfaceUpdated.of((update) => {
        const nextCount = countOf(update.state);
        lastCount = keptCount(lastCount, nextCount);
        setBodyFindCount(lastCount);
        if (update.docChanged && place !== undefined) {
          place = placeMapped(place, update.changes);
        }
        if (update.docChanged || update.selectionSet) {
          setBodyStatus({
            tab,
            size: utf8ByteLength(update.state.doc.toString()),
            chips: statusOf(update.state, table),
          });
          if (
            !settling &&
            surface.scrollDOM.getBoundingClientRect().height > 0
          ) {
            place = placeOf(surface);
          }
          holdBodyEditor(tab, {
            state: update.state,
            ...(place !== undefined && { place }),
          });
          syncLater();
        }
      }),
    ];

    lastSyncedText.current = docText;
    let startState: EditorState;
    if (held !== undefined && held.state.doc.toString() === docText) {
      startState = held.state.update({
        effects: StateEffect.reconfigure.of(extensions),
      }).state;
    } else {
      const doc = Text.of(docText.split('\n'));
      if (saved?.stateJson !== undefined) {
        try {
          const parsed: unknown = JSON.parse(saved.stateJson);
          if (
            isRecord(parsed) &&
            ownPropertyOf(parsed, 'history') !== undefined
          ) {
            startState = EditorState.fromJSON(
              {
                doc: docText,
                selection: ownPropertyOf(parsed, 'selection') ?? {
                  main: 0,
                  ranges: [{ anchor: 0, head: 0 }],
                },
                history: ownPropertyOf(parsed, 'history'),
              },
              { extensions },
              { history: historyField },
            );
          } else {
            startState = EditorState.create({ doc, extensions });
          }
        } catch {
          startState = EditorState.create({ doc, extensions });
        }
      } else {
        startState = EditorState.create({ doc, extensions });
      }
    }

    const made = editorAt(element, startState, table, restoredPlace, () => {
      settling = false;
    });
    const surface = made.view;
    surface.contentDOM.setAttribute(focusNameAttribute, 'raw-body');
    const onScroll = () => {
      if (!settling && surface.scrollDOM.getBoundingClientRect().height > 0) {
        place = placeOf(surface);
        holdBodyEditor(tab, {
          state: surface.state,
          ...(place !== undefined && { place }),
        });
        syncLater();
      }
    };
    surface.scrollDOM.addEventListener('scroll', onScroll, { passive: true });
    surfaceRef.current = surface;
    const query = initialFindQuery();
    const finding = currentFinding();
    appliedFind.current = {
      finding,
      query: query.text,
      options: query.options,
    };
    if (finding && query.text !== '') {
      applyFindQuery(surface, query);
    }
    setBodyFindCount(countOf(surface.state));
    setBodyStatus({
      tab,
      size: utf8ByteLength(surface.state.doc.toString()),
      chips: statusOf(surface.state, table),
    });

    const flushNow = (force = false) => {
      if (!dirty && !force) {
        return;
      }
      clearTimeout(syncTimer);
      dirty = false;
      if (!settling && surface.scrollDOM.getBoundingClientRect().height > 0) {
        place = placeOf(surface);
      }
      holdBodyEditor(tab, {
        state: surface.state,
        ...(place !== undefined && { place }),
      });
      const synced = surface.state.doc.toString();
      lastSyncedText.current = synced;
      updateRawBody(tab, synced, serializeRawEditor(surface.state, place));
    };

    const unregisterFlush = registerBodyFlush(tab, flushNow);

    return () => {
      clearTimeout(syncTimer);
      unregisterFlush();
      made.stop();
      surface.scrollDOM.removeEventListener('scroll', onScroll);
      if (!settling && surface.scrollDOM.getBoundingClientRect().height > 0) {
        place = placeOf(surface);
      }
      holdBodyEditor(tab, {
        state: surface.state,
        ...(place !== undefined && { place }),
      });
      if (dirty) {
        dirty = false;
        const synced = surface.state.doc.toString();
        lastSyncedText.current = synced;
        updateRawBody(tab, synced, serializeRawEditor(surface.state, place));
      }
      surfaceRef.current = undefined;
      surface.destroy();
      setBodyStatus(undefined);
    };
  }, [
    tab,
    table,
    askBodyFind,
    heldBodyEditor,
    holdBodyEditor,
    rawEditorOf,
    registerBodyFlush,
    setBodyStatus,
    setBodyFindCount,
    updateRawBody,
    updateUi,
  ]);

  useEffect(() => {
    const normalized = normalizeLf(rawText);
    if (lastSyncedText.current === normalized) {
      return;
    }
    lastSyncedText.current = normalized;
    const surface = surfaceRef.current;
    if (surface !== undefined && surface.state.doc.toString() !== normalized) {
      surface.dispatch({
        changes: {
          from: 0,
          to: surface.state.doc.length,
          insert: normalized,
        },
      });
    }
  }, [rawText]);

  useEffect(() => {
    const prev = appliedCompartments.current;
    if (
      prev.rawFormat === rawFormat &&
      prev.highlightSyntax === highlightSyntax
    ) {
      return;
    }
    prev.rawFormat = rawFormat;
    prev.highlightSyntax = highlightSyntax;
    surfaceRef.current?.dispatch({
      effects: coloring.current.reconfigure(
        colorsExtension(rawFormat, highlightSyntax),
      ),
    });
  }, [rawFormat, highlightSyntax]);

  useEffect(() => {
    const prev = appliedCompartments.current;
    if (prev.wordWrap === wordWrap) {
      return;
    }
    prev.wordWrap = wordWrap;
    surfaceRef.current?.dispatch({
      effects: wrapping.current.reconfigure(
        wordWrap ? linesWrapped.of(true) : [],
      ),
    });
  }, [wordWrap]);

  useEffect(() => {
    const prev = appliedCompartments.current;
    if (prev.showWhitespace === showWhitespace) {
      return;
    }
    prev.showWhitespace = showWhitespace;
    surfaceRef.current?.dispatch({
      effects: blanking.current.reconfigure(blanksShown.of(showWhitespace)),
    });
  }, [showWhitespace]);

  useEffect(() => {
    const prev = appliedCompartments.current;
    if (prev.marksOccurrences === marksOccurrences) {
      return;
    }
    prev.marksOccurrences = marksOccurrences;
    surfaceRef.current?.dispatch({
      effects: occurring.current.reconfigure(
        marksOccurrences ? editorOccurrences : [],
      ),
    });
  }, [marksOccurrences]);

  useEffect(() => {
    const prev = appliedCompartments.current;
    if (prev.closeBrackets === autoCloseBrackets) {
      return;
    }
    prev.closeBrackets = autoCloseBrackets;
    surfaceRef.current?.dispatch({
      effects: closingBrackets.current.reconfigure(
        bracketsClose.of(autoCloseBrackets),
      ),
    });
  }, [autoCloseBrackets]);

  useRezoomed(fontSize, () => {
    const surface = surfaceRef.current;
    if (surface !== undefined) {
      refitAtPlace(surface, zoomHeld);
    }
  });

  useEffect(() => {
    const surface = surfaceRef.current;
    if (surface === undefined) {
      return;
    }
    const prev = appliedFind.current;
    const changed =
      prev.finding !== bodyFinding ||
      prev.query !== bodyQuery ||
      !sameSearchOptions(prev.options, bodyOptions);
    appliedFind.current = {
      finding: bodyFinding,
      query: bodyQuery,
      options: bodyOptions,
    };
    applyFindQuery(
      surface,
      bodyFinding && bodyQuery !== ''
        ? { text: bodyQuery, options: bodyOptions }
        : undefined,
    );
    if (bodyFinding && changed && bodyQuery !== '') {
      findNearest(surface);
    }
  }, [bodyFinding, bodyQuery, bodyOptions]);

  useEffect(() => {
    if (findAsks === handledFindAsks.current) {
      return;
    }
    handledFindAsks.current = findAsks;
    if (bodyFinding) {
      findInput.current?.focus();
      findInput.current?.select();
    }
  }, [findAsks, bodyFinding]);

  const formatJsonNow = useEffectEvent((): boolean => {
    const surface = surfaceRef.current;
    const text = surface ? surface.state.doc.toString() : rawText;
    const formatted = formatJsonLossless(text);
    if (formatted === undefined) {
      return false;
    }
    if (surface !== undefined) {
      if (formatted !== text) {
        surface.dispatch({
          changes: {
            from: 0,
            to: surface.state.doc.length,
            insert: formatted,
          },
        });
      }
    } else if (tab !== undefined) {
      updateRawBody(tab, formatted);
    }
    return true;
  });

  useEffect(() => {
    if (formatAsks === handledFormat.current) {
      return;
    }
    handledFormat.current = formatAsks;
    if (!formatJsonNow()) {
      receiveShell({
        type: 'notice',
        level: 'error',
        message: strings.http.invalidJson,
      });
    }
  }, [formatAsks, receiveShell]);

  const currentQuery: FindQuery = {
    text: bodyQuery,
    options: bodyOptions,
  };

  const finder: FindBarControls = {
    finding: bodyFinding,
    setFinding: (next) =>
      updateUi({
        bodyFinding: typeof next === 'function' ? next(bodyFinding) : next,
      }),
    replacing: bodyReplacing,
    setReplacing: (next) =>
      updateUi({
        bodyReplacing: typeof next === 'function' ? next(bodyReplacing) : next,
      }),
    query: currentQuery,
    setQuery: (next) => {
      const resolved = typeof next === 'function' ? next(currentQuery) : next;
      updateUi({ bodyQuery: resolved.text, bodyOptions: resolved.options });
    },
    replacement: bodyReplacement,
    setReplacement: (next) =>
      updateUi({
        bodyReplacement:
          typeof next === 'function' ? next(bodyReplacement) : next,
      }),
    findInput,
  };

  return {
    host,
    surfaceRef,
    finder,
    findCount,
  };
}
