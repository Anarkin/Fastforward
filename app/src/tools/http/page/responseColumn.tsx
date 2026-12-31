import { useCallback, useMemo, useRef } from 'react';
import type { KeptText } from '../../../components/cells/page/cellView';
import { textEncodingMenu } from '../../../components/encodings/page/encodings';
import { LanguageButton } from '../../../components/syntax/page/languageChoice';
import {
  languageChoiceOf,
  shownLanguage,
} from '../../../components/syntax/page/languageMenu';
import { ViewerFindBar } from '../../../components/viewer/page/findBar';
import {
  viewedKeymap,
  type ViewMode,
} from '../../../components/viewer/page/keymap';
import { PagedByteBody } from '../../../components/viewer/page/pagedHexBody';
import { PagedTextBody } from '../../../components/viewer/page/pagedTextBody';
import { steppedColumn } from '../../../components/viewer/page/textSideways';
import {
  keptPagedSelectionOf,
  type PagedBytesCache,
  type PagedSideways,
} from '../../../components/viewer/page/pagedTypes';
import { Chips } from '../../../lib/page/chips';
import { hinted } from '../../../lib/page/chipTexts';
import { MenuButton } from '../../../lib/page/menu';
import { keyPressed } from '../../../lib/page/shortcuts';
import { labelTip, tip } from '../../../lib/page/tips';
import { StatusLine } from '../../../lib/page/statusLine';
import { Toolbar } from '../../../lib/page/toolbar';
import { ZoomControl } from '../../../lib/page/zoomControl';
import { useZoomKeys, useZoomWheel } from '../../../lib/page/zoomKeys';
import { strings } from '../../../lib/shared/strings';
import { useShell, useShellActions } from '../../../shell/page/store';
import { useTabZoom } from '../../../shell/page/tabZoom';
import type { ResponseSummary } from '../shared/protocol';
import { responsePreviewUrl } from '../shared/responses';
import { usePaneScroll } from './paneScroll';
import { ResponseImagePreview } from './responseImagePreview';
import { useResponseView } from './responseView';
import { shownUiView } from './state';
import { useHttp, useHttpActions } from './store';

const responseModes: readonly ViewMode[] = ['hex', 'text', 'preview'];

function ResponseHeadersPane({
  response,
}: {
  readonly response: ResponseSummary;
}) {
  const headersPaneRef = useRef<HTMLDivElement>(null);
  const onHeadersScroll = usePaneScroll(headersPaneRef, 'headersScroll');
  return (
    <div className="column-body http-pane-body">
      <div
        ref={headersPaneRef}
        className="http-scroll-pane"
        onScroll={onHeadersScroll}
      >
        {response.redirects.length > 0 && (
          <div className="http-redirects">
            <div className="http-redirects-title">
              {strings.http.response.redirectsHeading}
            </div>
            {response.redirects.map((hop, idx) => (
              <div key={`${idx}-${hop.url}`} className="http-redirect-row">
                {strings.http.response.redirectStep(
                  idx + 1,
                  hop.method,
                  hop.status,
                  hop.url,
                )}
              </div>
            ))}
          </div>
        )}
        <div className="http-table-head http-resp-head">
          <span {...tip(strings.http.table.name, { cut: true })}>
            {strings.http.table.name}
          </span>
          <span {...tip(strings.http.table.value, { cut: true })}>
            {strings.http.table.value}
          </span>
        </div>
        {response.headers.length === 0 ? (
          <div className="row empty">{strings.http.table.noHeaders}</div>
        ) : (
          <div className="http-resp-headers">
            {response.headers.map((header, idx) => (
              <div
                key={`${idx}-${header.name}`}
                className="http-resp-header-row"
              >
                <span className="http-resp-cell">{header.name}</span>
                <span className="http-resp-cell">{header.value}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function ResponseColumn() {
  const column = useRef<HTMLElement>(null);
  const allAsked = useHttp((state) => state.allAsked);
  const {
    tab,
    sending,
    error,
    response,
    rightSection,
    responseEncoding,
    responseLanguage,
    responsePlace,
    responseFinding,
    responseQuery,
    mode,
    encoding,
    textViewing,
    hexViewing,
    findHook,
    findInput,
    place,
    onPlace,
    imageScale,
    imageDimensions,
    onImageShown,
    onImageLoadedSize,
    resetImageScale,
    imageControls,
    closeFind,
  } = useResponseView(column);

  const textSidewaysBody = `text ${encoding}`;
  const sidewaysAcross = useHttp((state) => {
    const stored = shownUiView(state).responseSideways;
    return stored?.body === textSidewaysBody ? steppedColumn(stored.column) : 0;
  });
  const textKeptLeft = useHttp((state) => {
    const stored = shownUiView(state).responseSideways;
    return stored?.body === textSidewaysBody ? stored.left : undefined;
  });
  const hexKeptLeft = useHttp((state) => {
    const stored = shownUiView(state).responseSideways;
    return stored?.body === 'hex' ? stored.left : undefined;
  });
  const cacheRows = useHttp((state) =>
    state.tab === undefined ? undefined : state.caches.get(state.tab)?.rows,
  );
  const cacheText = useHttp((state) =>
    state.tab === undefined ? undefined : state.caches.get(state.tab)?.text,
  );
  const cacheColors = useHttp((state) =>
    state.tab === undefined ? undefined : state.caches.get(state.tab)?.colors,
  );
  const cacheBytes = useHttp((state) =>
    state.tab === undefined ? undefined : state.caches.get(state.tab)?.bytes,
  );

  const {
    setRightSection,
    updateUi,
    setPretty,
    askResponseFind,
    selectAllResponse,
    postPaged,
    listenPaged,
    copyWholeResponse,
    readWholeResponseText,
    keepRows,
    keepText,
    keepColors,
    keepBytes,
    keepSideways,
    keepSelection,
  } = useHttpActions();

  const wordWrap = useShell((state) => state.textView.wordWrap);
  const showWhitespace = useShell((state) => state.textView.showWhitespace);
  const highlightSyntax = useShell((state) => state.textView.highlightSyntax);
  const highlightOccurrences = useShell(
    (state) => state.textView.highlightOccurrences,
  );
  const realSize = useShell((state) => state.imageView.realSize);
  const scrolling = useShell((state) => state.scrolling);
  const { changeTextView, changeImageView } = useShellActions();
  const tabZoom = useTabZoom(tab);

  const detectedLanguage =
    response?.language === 'plaintext' || response?.language === ''
      ? undefined
      : response?.language;

  const { choice: languageChoice, choose: chooseLanguage } = languageChoiceOf(
    detectedLanguage === undefined
      ? 'response.txt'
      : `response.${detectedLanguage}`,
    {
      on: highlightSyntax,
      change: (on) => changeTextView({ highlightSyntax: on }),
    },
    {
      language: responseLanguage,
      keep: (language) => updateUi({ responseLanguage: language }),
    },
  );

  const activeLanguage = shownLanguage(languageChoice, detectedLanguage);

  const onSidewaysChange = useCallback(
    (
      next:
        | PagedSideways
        | ((previous: PagedSideways | undefined) => PagedSideways),
    ) => {
      if (tab !== undefined) {
        keepSideways(tab, next);
      }
    },
    [tab, keepSideways],
  );

  const setBytes = useCallback(
    (next: PagedBytesCache | undefined) => {
      if (tab !== undefined) {
        keepBytes(tab, next);
      }
    },
    [tab, keepBytes],
  );

  const selectionRecord = useHttp((state) =>
    tab === undefined ? undefined : state.selections.get(tab),
  );

  const textSelection = useMemo(
    () =>
      keptPagedSelectionOf(
        selectionRecord,
        textSidewaysBody,
        textViewing?.version,
      ),
    [selectionRecord, textSidewaysBody, textViewing?.version],
  );

  const onTextSelection = useCallback(
    (kept: KeptText | undefined) => {
      if (tab !== undefined) {
        keepSelection(tab, textSidewaysBody, textViewing?.version, kept);
      }
    },
    [tab, textSidewaysBody, textViewing?.version, keepSelection],
  );

  const hexSelectionFor = useCallback(
    (bodyKey: string) =>
      keptPagedSelectionOf(selectionRecord, bodyKey, hexViewing?.version),
    [selectionRecord, hexViewing?.version],
  );
  const onHexSelectionChange = useCallback(
    (bodyKey: string, kept: KeptText | undefined) => {
      if (tab !== undefined) {
        keepSelection(tab, bodyKey, hexViewing?.version, kept);
      }
    },
    [tab, hexViewing?.version, keepSelection],
  );

  const zoomControl =
    imageControls !== undefined
      ? {
          percent: imageControls.percent,
          canZoomIn: imageControls.canZoomIn,
          canZoomOut: imageControls.canZoomOut,
          zoomBy: (steps: number) => imageControls.zoomBy(steps),
          resetZoom: imageControls.resetZoom,
        }
      : tabZoom;

  const showsImage =
    rightSection === 'body' &&
    mode === 'preview' &&
    response?.previewKind === 'image';

  useZoomWheel(
    column,
    (steps) => tabZoom.zoomBy(steps),
    undefined,
    tab !== undefined && !showsImage,
  );
  useZoomKeys(
    {
      zoomBy: (steps) => {
        if (
          showsImage &&
          imageControls !== undefined &&
          !(
            document.activeElement instanceof Element &&
            document.activeElement.closest('.http-left-column') !== null
          )
        ) {
          imageControls.zoomBy(steps);
          return;
        }
        tabZoom.zoomBy(steps);
      },
      resetZoom: () => {
        if (
          showsImage &&
          imageControls !== undefined &&
          !(
            document.activeElement instanceof Element &&
            document.activeElement.closest('.http-left-column') !== null
          )
        ) {
          imageControls.resetZoom();
          return;
        }
        tabZoom.resetZoom();
      },
    },
    tab !== undefined,
  );

  const headersLabel =
    response !== undefined && response.headers.length > 0
      ? strings.http.tabs.headersCount(response.headers.length)
      : strings.http.tabs.headers;

  return (
    <section
      ref={column}
      className="column viewer http-right-column search-scope"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (
          responseFinding &&
          response !== undefined &&
          rightSection === 'body' &&
          mode !== 'preview' &&
          keyPressed(viewedKeymap.stopFinding, event) !== undefined
        ) {
          event.preventDefault();
          closeFind();
          return;
        }
        const findHit = keyPressed(viewedKeymap.find, event);
        if (
          findHit !== undefined &&
          response !== undefined &&
          rightSection === 'body' &&
          mode !== 'preview'
        ) {
          event.preventDefault();
          event.stopPropagation();
          if (findHit === 'next' && responseFinding && responseQuery !== '') {
            findHook.step(1);
          } else {
            askResponseFind();
          }
          return;
        }
        if (
          event.target instanceof HTMLInputElement ||
          event.target instanceof HTMLTextAreaElement
        ) {
          return;
        }
        if (
          keyPressed(viewedKeymap.selectAll, event) !== undefined &&
          response !== undefined &&
          rightSection === 'body' &&
          mode !== 'preview'
        ) {
          event.preventDefault();
          selectAllResponse();
        }
      }}
    >
      <header className="column-title">
        <StatusLine
          announced={sending}
          empty={!sending && response === undefined}
        >
          {sending ? (
            <Chips chips={[strings.http.sending]} />
          ) : response !== undefined ? (
            <Chips
              chips={[
                hinted(
                  strings.http.response.statusChip(
                    response.status,
                    response.statusText,
                  ),
                  strings.http.response.statusTip,
                ),
                hinted(
                  strings.http.response.durationChip(response.durationMs),
                  strings.http.response.durationTip,
                ),
                hinted(
                  strings.common.fileSize(response.sizeBytes),
                  strings.common.sizeHint,
                ),
                ...(showsImage && imageDimensions !== undefined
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
            />
          ) : null}
        </StatusLine>
        {response !== undefined && rightSection === 'body' && (
          <Toolbar className="column-start viewer-actions">
            {response.redirects.length > 0 && (
              <button
                type="button"
                className="nav-button worded"
                {...tip(strings.http.response.redirectBadgeTip)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => setRightSection('headers')}
              >
                {strings.http.response.redirectBadge(response.redirects.length)}
              </button>
            )}
            {response.canPretty && (
              <button
                type="button"
                className={
                  response.pretty && mode === 'text'
                    ? 'nav-button worded toggle active'
                    : 'nav-button worded toggle'
                }
                aria-pressed={response.pretty}
                disabled={mode !== 'text' || sending}
                {...labelTip(strings.http.response.prettyTip)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => setPretty(!response.pretty)}
              >
                {strings.http.response.prettyFace}
              </button>
            )}
            <Toolbar role="group" aria-label={strings.viewer.viewAs}>
              {responseModes.map((each) => {
                const available =
                  each !== 'preview' || response.previewKind === 'image';
                return (
                  <button
                    key={each}
                    type="button"
                    className={
                      mode === each
                        ? 'nav-button worded toggle active'
                        : 'nav-button worded toggle'
                    }
                    {...labelTip(strings.http.response.modes[each])}
                    disabled={!available}
                    aria-pressed={mode === each}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => updateUi({ responseMode: each })}
                  >
                    {strings.http.response.modes[each]}
                  </button>
                );
              })}
            </Toolbar>
            <div className="viewer-encoding">
              <MenuButton
                title={strings.encodings.encoding}
                label={strings.encodings.short[encoding]}
                filter={strings.common.findEncoding}
                scrolling={scrolling}
                disabled={mode !== 'text' || response.pretty}
                items={textEncodingMenu(
                  responseEncoding ?? 'auto',
                  encoding,
                  (choice) => updateUi({ responseEncoding: choice }),
                )}
              />
            </div>
            <LanguageButton
              choice={languageChoice}
              detected={detectedLanguage}
              single
              choose={chooseLanguage}
              scrolling={scrolling}
              disabled={mode !== 'text'}
            />
            <Toolbar className="viewer-toggles">
              <button
                type="button"
                className={
                  showWhitespace
                    ? 'nav-button worded toggle active'
                    : 'nav-button worded toggle'
                }
                aria-pressed={showWhitespace}
                disabled={mode === 'preview'}
                {...labelTip(strings.common.showWhitespace)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() =>
                  changeTextView({ showWhitespace: !showWhitespace })
                }
              >
                {strings.common.whitespaceFace}
              </button>
              <button
                type="button"
                className={
                  wordWrap
                    ? 'nav-button worded toggle active'
                    : 'nav-button worded toggle'
                }
                aria-pressed={wordWrap}
                disabled={mode !== 'text'}
                {...labelTip(strings.common.wrap)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => changeTextView({ wordWrap: !wordWrap })}
              >
                {strings.common.wrapFace}
              </button>
            </Toolbar>
            {response.previewKind === 'image' && (
              <Toolbar className="viewer-toggles">
                <button
                  type="button"
                  className={
                    realSize
                      ? 'nav-button worded toggle active'
                      : 'nav-button worded toggle'
                  }
                  aria-pressed={realSize}
                  disabled={!showsImage}
                  {...labelTip(strings.viewer.realSize)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    updateUi({ imageScroll: undefined });
                    imageControls?.resetZoom();
                    changeImageView({ realSize: !realSize });
                  }}
                >
                  {strings.viewer.realSizeFace}
                </button>
              </Toolbar>
            )}
          </Toolbar>
        )}
        <Toolbar className="column-actions">
          <ZoomControl zoom={zoomControl} />
        </Toolbar>
      </header>

      <div className="http-pane-head">
        <span className="http-pane-title">{strings.http.tabs.response}</span>
      </div>

      <div
        className={
          response?.truncated && rightSection === 'body'
            ? 'http-column-bar http-response-bar'
            : 'http-column-bar http-response-bar search-area'
        }
      >
        <Toolbar role="tablist" aria-label={strings.http.tabs.response}>
          <button
            type="button"
            role="tab"
            aria-selected={rightSection === 'body'}
            className={
              rightSection === 'body'
                ? 'nav-button worded toggle active'
                : 'nav-button worded toggle'
            }
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setRightSection('body')}
          >
            {strings.http.tabs.body}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={rightSection === 'headers'}
            className={
              rightSection === 'headers'
                ? 'nav-button worded toggle active'
                : 'nav-button worded toggle'
            }
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setRightSection('headers')}
          >
            {headersLabel}
          </button>
        </Toolbar>
      </div>

      {error !== undefined && (
        <div className="column-body http-pane-body">
          <div className="error-message">{error}</div>
        </div>
      )}

      {response === undefined && error === undefined && (
        <div className="column-body http-pane-body">
          <div className="row empty">{strings.http.response.empty}</div>
        </div>
      )}

      {response !== undefined && rightSection === 'body' && (
        <>
          {response.truncated && (
            <div className="http-banner search-area">
              <span className="http-banner-text">
                {strings.http.response.truncated}
              </span>
            </div>
          )}
          {responseFinding && mode !== 'preview' && (
            <ViewerFindBar
              searched={findHook}
              inPdf={false}
              proportional={false}
              input={findInput}
              focusName="response-find"
              onClose={closeFind}
            />
          )}
          {showsImage && tab !== undefined ? (
            <div className="column-body http-pane-body">
              <ResponseImagePreview
                url={responsePreviewUrl(tab, response.id)}
                vector={/svg/i.test(response.contentType)}
                scale={imageScale}
                onShown={onImageShown}
                onLoadedSize={onImageLoadedSize}
                onResetScale={resetImageScale}
                onWheelZoom={(steps, pointer) =>
                  imageControls?.zoomBy(steps, pointer)
                }
              />
            </div>
          ) : response.viewSizeBytes === 0 && response.sizeBytes === 0 ? (
            <div className="column-body http-pane-body">
              <div className="row empty">{strings.http.response.emptyBody}</div>
            </div>
          ) : mode === 'hex' && hexViewing !== undefined ? (
            <PagedByteBody
              key={response.id}
              layout="hex"
              viewing={hexViewing}
              find={responseFinding ? findHook.find : undefined}
              onPlace={onPlace}
              zoom={tabZoom}
              scrolling={scrolling}
              autoFocus={false}
              focusName="response-body"
              showWhitespace={showWhitespace}
              highlightOccurrences={highlightOccurrences}
              allAsked={allAsked}
              topByte={responsePlace}
              placeOf={place}
              setTopByte={onPlace}
              keptLeft={hexKeptLeft}
              onSidewaysChange={onSidewaysChange}
              bytes={cacheBytes}
              setBytes={setBytes}
              selectionFor={hexSelectionFor}
              onSelectionChange={onHexSelectionChange}
              post={postPaged}
              listen={listenPaged}
              copyWhole={copyWholeResponse}
            />
          ) : textViewing !== undefined ? (
            <PagedTextBody
              key={`${response.id}:${response.pretty}:${encoding}`}
              encoding={encoding}
              language={activeLanguage}
              viewing={textViewing}
              find={responseFinding ? findHook.find : undefined}
              place={place}
              onPlace={onPlace}
              zoom={tabZoom}
              scrolling={scrolling}
              autoFocus={false}
              focusName="response-body"
              wordWrap={wordWrap}
              showWhitespace={showWhitespace}
              highlightOccurrences={highlightOccurrences}
              allAsked={allAsked}
              sidewaysAcross={sidewaysAcross}
              keptLeft={textKeptLeft}
              onSidewaysChange={onSidewaysChange}
              keptRows={cacheRows}
              keepRows={keepRows}
              keptText={cacheText}
              keepText={keepText}
              keptColors={cacheColors}
              keepColors={keepColors}
              readWholeText={readWholeResponseText}
              keptSelection={textSelection}
              onKeptSelection={onTextSelection}
              post={postPaged}
              listen={listenPaged}
              copyWhole={copyWholeResponse}
            />
          ) : (
            <div className="column-body viewer-body" />
          )}
        </>
      )}

      {response !== undefined && rightSection === 'headers' && (
        <ResponseHeadersPane response={response} />
      )}
    </section>
  );
}
