import { EditorFindBar } from '../../../components/editing/page/findBar';
import { MenuButton } from '../../../lib/page/menu';
import { Words } from '../../../lib/page/name';
import { tip } from '../../../lib/page/tips';
import { Toolbar } from '../../../lib/page/toolbar';
import { fontZoomed, type ZoomedFont } from '../../../lib/page/zoom';
import { strings } from '../../../lib/shared/strings';
import { useShell } from '../../../shell/page/store';
import { useTabZoom } from '../../../shell/page/tabZoom';
import { bodyKinds, rawFormats } from '../shared/model';
import { KeyValueTable } from './keyValueTable';
import { MultipartTable } from './multipartTable';
import { useRawBodyEditor } from './rawBodyView';
import { shownDraft } from './state';
import { useHttp, useHttpActions } from './store';

function RawBodySurface({ zoom }: { readonly zoom: ZoomedFont }) {
  const { host, surfaceRef, finder, findCount } = useRawBodyEditor(
    zoom.fontSize,
  );
  return (
    <>
      <div
        ref={host}
        className="column-body editor-body http-raw-editor search-area"
        {...fontZoomed(zoom)}
      />
      <EditorFindBar
        view={surfaceRef}
        finder={finder}
        findCount={findCount}
        below={false}
      />
    </>
  );
}

export function BodyPanel() {
  const tab = useHttp((state) => state.tab);
  const body = useHttp((state) => shownDraft(state)?.body);
  const hasRawText = useHttp(
    (state) => (shownDraft(state)?.rawText ?? '').trim() !== '',
  );
  const scrolling = useShell((state) => state.scrolling);
  const {
    setBodyKind,
    setRawFormat,
    clearRawFile,
    setUrlencodedRows,
    setMultipartRows,
    chooseMultipartFile,
    askBodyFormat,
  } = useHttpActions();
  const zoom = useTabZoom(tab);

  if (body === undefined) {
    return null;
  }

  return (
    <>
      <div className="http-subbar">
        <Toolbar>
          {bodyKinds.map((kind) => (
            <button
              key={kind}
              type="button"
              aria-pressed={body.kind === kind}
              className={
                body.kind === kind
                  ? 'nav-button worded toggle active'
                  : 'nav-button worded toggle'
              }
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => setBodyKind(kind)}
            >
              {strings.http.bodyKinds[kind]}
            </button>
          ))}
        </Toolbar>
        {body.kind === 'raw' && (
          <Toolbar>
            {body.rawFormat === 'json' && (
              <button
                type="button"
                className="nav-button worded"
                disabled={!hasRawText}
                {...tip(strings.http.formatJsonTip)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={askBodyFormat}
              >
                {strings.http.formatJson}
              </button>
            )}
            <MenuButton
              title={strings.common.language}
              label={strings.http.rawFormats[body.rawFormat]}
              scrolling={scrolling}
              items={rawFormats.map((fmt) => ({
                label: strings.http.rawFormats[fmt],
                checked: fmt === body.rawFormat,
                onClick: () => setRawFormat(fmt),
              }))}
            />
          </Toolbar>
        )}
      </div>

      {body.kind === 'none' && (
        <div className="column-body http-pane-body">
          <div className="row empty">{strings.http.noBody}</div>
        </div>
      )}

      {body.kind === 'raw' && (
        <>
          {body.rawFile !== undefined && (
            <div className="http-banner">
              <span className="http-banner-text">
                <Words>
                  {hasRawText
                    ? strings.http.externalFileOverridden(body.rawFile)
                    : strings.http.externalFile(
                        body.rawFile,
                        body.rawFileVariables === true,
                      )}
                </Words>
              </span>
              <button
                type="button"
                className="nav-button worded"
                onClick={clearRawFile}
              >
                {strings.http.clearExternalFile}
              </button>
            </div>
          )}
          <div className="http-editor-area">
            <RawBodySurface zoom={zoom} />
          </div>
        </>
      )}

      {body.kind === 'urlencoded' && (
        <div className="column-body http-pane-body">
          <KeyValueTable
            tableName="urlencoded"
            rows={body.urlencoded}
            onChange={setUrlencodedRows}
          />
        </div>
      )}

      {body.kind === 'multipart' && (
        <div className="column-body http-pane-body">
          <MultipartTable
            rows={body.multipart}
            onChange={setMultipartRows}
            onChooseFile={chooseMultipartFile}
          />
        </div>
      )}
    </>
  );
}
