import { Chips } from '../../../lib/page/chips';
import { sizedStatus } from '../../../components/editing/page/status';
import { tip } from '../../../lib/page/tips';
import { useEffect, useRef } from 'react';
import { useBinding } from '../../../lib/page/shortcuts';
import { useFocusKeeper } from '../../../lib/page/viewFocus';
import { strings } from '../../../lib/shared/strings';
import { useShell, useShellActions } from '../../../shell/page/store';
import { Words } from '../../../lib/page/name';
import { languageOf } from '../../../lib/page/languages';
import { startColorer } from '../../../components/syntax/page/colorer';
import { StatusLine } from '../../../lib/page/statusLine';
import {
  languageChoiceOf,
  shownLanguage,
} from '../../../components/syntax/page/languageMenu';
import { LanguageButton } from '../../../components/syntax/page/languageChoice';
import { PathTitle } from '../../../lib/page/pathTitle';
import { editorKeymap } from './keymap';
import { useEditor, useEditorActions } from './store';
import { useEditorView } from './view';
import { editedShown, languageShown, unsavedShown } from './state';
import { useEditorFinding } from './finding';
import { EditorFindBar } from '../../../components/editing/page/findBar';
import { EditorToolbar } from './toolbar';
import { EditorAsks } from './asks';
import { Toolbar } from '../../../lib/page/toolbar';
import { fontZoomed } from '../../../lib/page/zoom';
import { ZoomControl } from '../../../lib/page/zoomControl';
import { PathMenuButton } from '../../../shell/page/pathMenuButton';
import { useZoomKeys, useZoomWheel } from '../../../lib/page/zoomKeys';
import { useTabZoom } from '../../../shell/page/tabZoom';

export function Editor() {
  useEffect(startColorer, []);
  const file = useEditor((state) => state.file) ?? '';
  const edited = useEditor(editedShown);
  const highlightSyntax = useShell((state) => state.textView.highlightSyntax);
  const scrolling = useShell((state) => state.scrolling);
  const { changeTextView, closeTab } = useShellActions();
  const chosenLanguage = useEditor(languageShown);
  const {
    chooseLanguage: keepLanguage,
    compareVersions,
    viewEdited,
  } = useEditorActions();
  const { choice: languageChoice, choose: chooseLanguage } = languageChoiceOf(
    file,
    {
      on: highlightSyntax,
      change: (on) => changeTextView({ highlightSyntax: on }),
    },
    {
      language: chosenLanguage,
      keep: keepLanguage,
    },
  );
  const detectedLanguage = languageOf(file);
  const language = shownLanguage(languageChoice, detectedLanguage);
  const canOpenHttp = (chosenLanguage ?? detectedLanguage) === 'http';
  const tab = useEditor((state) => state.tab);
  const zoom = useTabZoom(tab);
  const {
    host,
    view,
    endingsShown,
    indentShown,
    status,
    findCount,
    findAsk,
    goingToLine,
    setGoingToLine,
    lineCount,
    states,
  } = useEditorView(language, zoom.fontSize, canOpenHttp);
  const finder = useEditorFinding(view, findAsk, tab, states);
  const { keepEditing } = useEditorActions();
  const section = useRef<HTMLElement>(null);
  const unloaded = tab !== undefined && edited?.version === undefined;
  useBinding(
    editorKeymap.closeEditor,
    () => {
      if (tab !== undefined) {
        closeTab(tab);
      }
    },
    unloaded,
  );
  useBinding(
    editorKeymap.viewEdited,
    () => {
      if (tab !== undefined) {
        viewEdited(tab, 0);
      }
    },
    unloaded,
  );
  useBinding(
    editorKeymap.compareVersions,
    () => {
      if (tab !== undefined) {
        compareVersions(tab);
      }
    },
    unloaded,
  );
  useZoomKeys(zoom);
  useZoomWheel(section, zoom.zoomBy);
  useFocusKeeper(section, (focus) => {
    if (tab !== undefined) {
      keepEditing(tab, { focus });
    }
  });

  const said = edited?.error;
  const sized = sizedStatus(edited?.size, status);

  const unsaved = useEditor(unsavedShown);
  const mark = edited?.readOnly
    ? strings.editor.readOnlyMark
    : unsaved
      ? strings.editor.unsaved
      : undefined;

  return (
    <section className="column viewer editor search-scope" ref={section}>
      <EditorToolbar
        view={view}
        endingsShown={endingsShown}
        indentShown={indentShown}
        language={
          <LanguageButton
            choice={languageChoice}
            detected={detectedLanguage}
            single
            choose={chooseLanguage}
            onChosen={() => view.current?.focus()}
            scrolling={scrolling}
          />
        }
        status={
          <>
            {sized === undefined || said !== undefined ? (
              <StatusLine empty />
            ) : (
              <StatusLine>
                <Chips chips={sized} />
              </StatusLine>
            )}
            <Toolbar className="column-actions">
              <ZoomControl zoom={zoom} />
              <PathMenuButton />
            </Toolbar>
          </>
        }
      />
      <div className="path-row editor-path search-area">
        <PathTitle path={file} file />
        {mark !== undefined && (
          <span
            className={`editor-mark ${unsaved ? 'unsaved' : ''}`}
            {...tip(mark)}
          >
            {unsaved ? strings.symbols.unsaved : mark}
          </span>
        )}
      </div>
      <EditorFindBar view={view} finder={finder} findCount={findCount} />
      {said === undefined ? (
        <>
          <div
            className="column-body editor-body"
            ref={host}
            {...fontZoomed(zoom)}
          />
        </>
      ) : (
        <>
          <div className="column-body editor-body">
            <div className="viewer-error">
              <Words>{said}</Words>
            </div>
          </div>
        </>
      )}
      <EditorAsks
        view={view}
        goingToLine={goingToLine}
        lineCount={lineCount}
        setGoingToLine={setGoingToLine}
      />
    </section>
  );
}
