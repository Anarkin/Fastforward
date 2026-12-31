import { ColumnStatus } from '../../../lib/page/columnStatusLine';
import { hinted } from '../../../lib/page/chipTexts';
import { drawnSize, tabSizeItems } from '../../../lib/page/tabSizeMenu';
import { tabSizeOf } from '../../../lib/page/tabStops';
import { labelTip } from '../../../lib/page/tips';
import { useCallback, useEffect, useRef, useState } from 'react';
import { type ViewMode } from './keymap';
import { columnFocusOf } from '../../../lib/page/columnFocus';
import { focusBack, useFocusKeeper } from '../../../lib/page/viewFocus';
import { useRestore } from '../../../lib/page/restore';
import { useViewerFind } from './find';
import { ViewerFindBar } from '../../../components/viewer/page/findBar';
import { useMarkdownFind } from './markdownFinds';
import { usePdfPreview } from './pdfPreview';
import { useImageZoom } from './imageZooming';
import { strings } from '../../../lib/shared/strings';
import { useShell, useShellActions } from '../../../shell/page/store';
import { MenuButton } from '../../../lib/page/menu';
import { TextBody } from './textBody';
import { ByteBody } from './hexBody';
import { PreviewBody } from './previewBody';
import { firstMode, previewKinds, previewOf } from './previews';
import {
  encodingMenu,
  shownEncoding,
  type EncodingChoice,
} from '../../../components/encodings/page/encodings';
import {
  shownLanguage,
  languageChoiceOf,
} from '../../../components/syntax/page/languageMenu';
import { LanguageButton } from '../../../components/syntax/page/languageChoice';
import { languageOf } from '../../../lib/page/languages';
import { startColorer } from '../../../components/syntax/page/colorer';
import { PathTitle } from '../../../lib/page/pathTitle';
import { fileLooks } from './fileLooks';
import { useViewer, useViewerActions } from './store';
import { choicesOf } from './state';
import { ViewedVersionButton } from './versionButton';
import { viewerKey } from './keys';
import { Toolbar } from '../../../lib/page/toolbar';
import { ZoomControl } from '../../../lib/page/zoomControl';
import { PathMenuButton } from '../../../shell/page/pathMenuButton';
import { useZoomKeys, useZoomWheel } from '../../../lib/page/zoomKeys';
import { useTabZoom } from '../../../shell/page/tabZoom';

const modes: readonly {
  readonly mode: ViewMode;
  readonly title: string;
}[] = [
  { mode: 'hex', title: strings.viewer.viewHex },
  { mode: 'text', title: strings.viewer.viewText },
  {
    mode: 'preview',
    title: strings.viewer.viewPreview,
  },
];

export function Viewer() {
  useEffect(startColorer, []);
  const file = useViewer((state) => state.file) ?? '';
  const viewing = useViewer(({ viewed, tab }) =>
    viewed?.tab === tab ? viewed : undefined,
  );
  const choices = useViewer(choicesOf);
  const { choose: onChoose } = useViewerActions();
  const chosen = choices.mode;
  const setChosen = (mode: ViewMode) => onChoose({ mode });
  const encoding = choices.encoding ?? 'auto';
  const setEncoding = (choice: EncodingChoice) =>
    onChoose({ encoding: choice });
  const highlightSyntax = useShell((state) => state.textView.highlightSyntax);
  const wordWrap = useShell((state) => state.textView.wordWrap);
  const showWhitespace = useShell((state) => state.textView.showWhitespace);
  const realSize = useShell((state) => state.imageView.realSize);
  const scrolling = useShell((state) => state.scrolling);
  const { changeTextView, changeImageView, openSetting } = useShellActions();
  const { editTabSizeSource } = useViewerActions();
  const fileTabSize = useViewer((state) =>
    state.tab === undefined
      ? undefined
      : state.tabs.get(state.tab)?.fileTabSize,
  );
  const tabsShown = {
    ...(fileTabSize !== undefined && { file: fileTabSize }),
    settings: tabSizeOf(undefined),
  };
  const { choice: languageChoice, choose: chooseLanguage } = languageChoiceOf(
    file,
    {
      on: highlightSyntax,
      change: (on) => changeTextView({ highlightSyntax: on }),
    },
    {
      language: choices.language,
      keep: (language) => onChoose({ language }),
    },
  );
  const tab = useViewer((state) => state.tab);
  const {
    placeOf,
    keepPlace,
    editViewed,
    keptViewer,
    keepViewer,
    consumeSuggestedSearch,
    compareVersions,
  } = useViewerActions();
  const place = useCallback(
    () => (tab === undefined ? 0 : placeOf(tab)),
    [tab, placeOf],
  );
  const onPlace = useCallback(
    (byte: number) => {
      if (tab !== undefined) {
        keepPlace(tab, byte);
      }
    },
    [tab, keepPlace],
  );
  const encodingTrigger = useRef<HTMLButtonElement>(null);
  const languageTrigger = useRef<HTMLButtonElement>(null);
  const versionTrigger = useRef<HTMLButtonElement>(null);
  const preview = previewOf(file);
  const available = (each: ViewMode) =>
    each !== 'preview' || preview !== undefined;
  const mode = chosen ?? firstMode(file);
  const shown = shownEncoding(encoding, viewing);
  const readsText = mode === 'text' && shown !== 'bytes';
  const detectedLanguage = languageOf(file);
  const language = shownLanguage(languageChoice, detectedLanguage);
  const showsImage = mode === 'preview' && preview === 'image';
  const showsVideo = mode === 'preview' && preview === 'video';
  const showsVisual = showsImage || showsVideo;
  const showsCode = mode === 'preview' && preview === 'markdown';
  const imageDimensions = useViewer((state) =>
    tab === undefined ? undefined : state.tabs.get(tab)?.imageDimensions,
  );
  const viewer = useRef<HTMLElement>(null);
  const image = useImageZoom(viewer, tab);
  const toggleRealSize = () => {
    image.resetZoom();
    changeImageView({ realSize: !realSize });
  };
  const choose = (wanted: ViewMode) => {
    if (available(wanted)) {
      setChosen(wanted);
    }
  };
  const finder = useViewerFind(
    tab,
    mode === 'preview' ? undefined : viewing,
    mode === 'hex' || shown === 'bytes' ? 'windows-1252' : shown,
  );
  const pdf = usePdfPreview(tab);
  const markdown = useMarkdownFind(tab);
  const inPdf = mode === 'preview' && preview === 'pdf';
  const inMarkdown = mode === 'preview' && preview === 'markdown';
  const searched = inPdf ? pdf.find : inMarkdown ? markdown.find : finder;
  const finding = useViewer(
    (state) =>
      tab !== undefined && state.tabs.get(tab)?.tabView?.finding === true,
  );
  const setFinding = (open: boolean) => {
    if (tab !== undefined) {
      keepViewer(tab, { finding: open });
    }
  };
  const [focusAsks, setFocusAsks] = useState(0);
  const findInput = useRef<HTMLInputElement>(null);
  const openFind = (stepIfOpen = false) => {
    const suggested =
      tab === undefined ? undefined : consumeSuggestedSearch(tab);
    if (suggested !== undefined) {
      const switchesToText = showsVisual;
      const target = switchesToText ? finder : searched;
      if (switchesToText) {
        setChosen('text');
      }
      target.searchFor(suggested);
      setFinding(true);
      setFocusAsks((count) => count + 1);
      return;
    }
    if (stepIfOpen && finding && !showsVisual && searched.query !== '') {
      searched.step(1);
      return;
    }
    if (showsVisual) {
      setChosen('text');
    }
    setFinding(true);
    setFocusAsks((count) => count + 1);
  };
  const textZoom = useTabZoom(tab);
  const zoom = showsVisual ? image : inPdf ? pdf.zoom : textZoom;
  useZoomKeys(zoom);
  useZoomWheel(viewer, (steps, event) =>
    showsVisual ? image.zoomBy(steps, event) : zoom.zoomBy(steps),
  );
  useFocusKeeper(viewer, (focus) => {
    if (tab !== undefined) {
      keepViewer(tab, { focus });
    }
  });
  const bodyShown = viewing !== undefined;
  useRestore(
    tab === undefined ? undefined : keptViewer(tab).focus,
    () => bodyShown && viewer.current !== null,
    (focus) => viewer.current !== null && focusBack(viewer.current, focus),
    { key: tab },
  );
  const focusBody = () => columnFocusOf(viewer.current)?.focus();
  const clearSuggested = () => {
    if (tab !== undefined) {
      consumeSuggestedSearch(tab);
    }
  };
  const closeFind = () => {
    clearSuggested();
    columnFocusOf(findInput.current)?.focus();
    setFinding(false);
    finder.search('');
    pdf.find.search('');
    markdown.find.search('');
  };
  const findBarSearched = {
    ...searched,
    search: (query: string) => {
      clearSuggested();
      searched.search(query);
    },
    choose: (options: typeof searched.options) => {
      clearSuggested();
      searched.choose(options);
    },
    step: (by: 1 | -1) => {
      clearSuggested();
      searched.step(by);
    },
  };
  useEffect(() => {
    if (focusAsks > 0) {
      findInput.current?.focus();
      findInput.current?.select();
    }
  }, [focusAsks]);

  return (
    <section
      className="column viewer search-scope"
      ref={viewer}
      onKeyDown={(event) => {
        const pressed = viewerKey(event, {
          mode,
          readsText,
          showsImage: showsVisual,
          showsCode,
        });
        if (pressed === undefined) {
          return;
        }
        event.preventDefault();
        switch (pressed.kind) {
          case 'find':
            openFind();
            return;
          case 'findNext':
            openFind(true);
            return;
          case 'edit':
            if (tab !== undefined) {
              editViewed(
                tab,
                place(),
                encoding === 'auto' || encoding === 'bytes'
                  ? undefined
                  : encoding,
              );
            }
            return;
          case 'viewAs':
            choose(pressed.mode);
            return;
          case 'encoding':
            encodingTrigger.current?.click();
            return;
          case 'language':
            languageTrigger.current?.click();
            return;
          case 'version':
            versionTrigger.current?.click();
            return;
          case 'compareVersions':
            compareVersions();
            return;
          case 'wrap':
            changeTextView({ wordWrap: !wordWrap });
            return;
          case 'whitespace':
            changeTextView({ showWhitespace: !showWhitespace });
            return;
          case 'realSize':
            toggleRealSize();
        }
      }}
    >
      <header className="column-title">
        <Toolbar className="column-start viewer-actions">
          <Toolbar role="group" aria-label={strings.viewer.viewAs}>
            {modes.map(({ mode: each, title }) => (
              <button
                key={each}
                className={`nav-button toggle worded ${mode === each ? 'active' : ''}`}
                {...labelTip(title, {
                  ...(each === 'preview' && {
                    rows: previewKinds(),
                  }),
                })}
                disabled={!available(each)}
                aria-pressed={mode === each}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(each)}
              >
                {title}
              </button>
            ))}
          </Toolbar>
          <ViewedVersionButton trigger={versionTrigger} onChosen={focusBody} />
          <div className="viewer-encoding">
            <MenuButton
              scrolling={scrolling}
              title={strings.encodings.encoding}
              trigger={encodingTrigger}
              onChosen={focusBody}
              label={strings.encodings.short[shown]}
              filter={strings.common.findEncoding}
              items={encodingMenu(encoding, shown, setEncoding)}
              disabled={mode !== 'text'}
            />
          </div>
          <div className="viewer-tab-size">
            <MenuButton
              scrolling={scrolling}
              title={strings.indentation.title}
              onChosen={focusBody}
              label={strings.indentation.tabSize(drawnSize(tabsShown))}
              items={tabSizeItems(tabsShown, {
                file: editTabSizeSource,
                settings: openSetting,
              })}
              disabled={mode !== 'text'}
            />
          </div>
          <LanguageButton
            choice={languageChoice}
            detected={detectedLanguage}
            single
            choose={chooseLanguage}
            trigger={languageTrigger}
            onChosen={focusBody}
            scrolling={scrolling}
            disabled={!readsText}
          />
          <Toolbar className="viewer-toggles">
            <button
              className={`nav-button toggle worded ${showWhitespace ? 'active' : ''}`}
              {...labelTip(strings.common.showWhitespace)}
              aria-pressed={showWhitespace}
              disabled={mode === 'preview' && !showsCode}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() =>
                changeTextView({ showWhitespace: !showWhitespace })
              }
            >
              {strings.common.whitespaceFace}
            </button>
            <button
              className={`nav-button toggle worded ${wordWrap ? 'active' : ''}`}
              {...labelTip(strings.common.wrap)}
              aria-pressed={wordWrap}
              disabled={!readsText}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => changeTextView({ wordWrap: !wordWrap })}
            >
              {strings.common.wrapFace}
            </button>
          </Toolbar>
          <Toolbar className="viewer-toggles">
            <button
              className={`nav-button toggle worded ${realSize ? 'active' : ''}`}
              {...labelTip(strings.viewer.realSize)}
              aria-pressed={realSize}
              disabled={!showsVisual}
              onMouseDown={(event) => event.preventDefault()}
              onClick={toggleRealSize}
            >
              {strings.viewer.realSizeFace}
            </button>
          </Toolbar>
        </Toolbar>
        <ColumnStatus loading={viewing === undefined}>
          {viewing?.size === undefined
            ? undefined
            : [
                hinted(
                  strings.common.fileSize(viewing.size),
                  strings.common.sizeHint,
                ),
                ...(showsVisual &&
                viewing.error === undefined &&
                imageDimensions !== undefined
                  ? [
                      hinted(
                        strings.common.dimensions(
                          imageDimensions.width,
                          imageDimensions.height,
                        ),
                        strings.common.dimensionsHint,
                      ),
                    ]
                  : []),
              ]}
        </ColumnStatus>
        <Toolbar className="column-actions">
          <ZoomControl zoom={zoom} />
          <PathMenuButton />
        </Toolbar>
      </header>
      <div className="path-row search-area">
        <PathTitle path={file} file looks={fileLooks(viewing?.hidden ?? [])} />
      </div>
      {finding && !showsVisual && (
        <ViewerFindBar
          searched={findBarSearched}
          inPdf={inPdf}
          proportional={inPdf || inMarkdown}
          input={findInput}
          onClose={closeFind}
        />
      )}
      {viewing === undefined ? (
        <div className="column-body viewer-body" />
      ) : mode === 'preview' && preview !== undefined ? (
        <PreviewBody
          file={file}
          preview={preview}
          viewing={viewing}
          realSize={realSize}
          pdf={pdf.controls}
          markdown={markdown.controls}
        />
      ) : mode === 'hex' || shown === 'bytes' ? (
        <ByteBody
          key={mode === 'hex' ? 'hex' : 'text'}
          layout={mode === 'hex' ? 'hex' : 'text'}
          viewing={viewing}
          find={finder.find}
          onPlace={onPlace}
        />
      ) : (
        <TextBody
          key={shown}
          encoding={shown}
          language={language}
          viewing={viewing}
          find={finder.find}
          place={place}
          onPlace={onPlace}
        />
      )}
    </section>
  );
}
