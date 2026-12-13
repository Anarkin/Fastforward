import { labelTip, tip } from '../../../lib/page/tips';
import { clicked } from '../../../lib/shared/keymap';
import { strings } from '../../../lib/shared/strings';
import type { PaintFont, PaintToolKind } from '../shared/objects';
import {
  paintFontSizesEm,
  paintPalette,
  paintStrokeWidths,
} from '../shared/palette';
import { paintKeymap } from './keymap';
import { currentTabObjects, usePaint, usePaintActions } from './store';

const paintTools: readonly PaintToolKind[] = [
  'select',
  'pencil',
  'text',
  'rectangle',
];

const paintFonts: readonly PaintFont[] = ['sans', 'mono'];

const keepFocus = (event: React.MouseEvent<HTMLButtonElement>) =>
  event.preventDefault();

export function PaintSidebar({
  hasImage,
  onFocusSurface,
}: {
  readonly hasImage: boolean;
  readonly onFocusSurface?: () => void;
}) {
  const tool = usePaint((state) => state.tool);
  const pencil = usePaint((state) => state.pencil);
  const text = usePaint((state) => state.text);
  const rectangle = usePaint((state) => state.rectangle);
  const objects = usePaint(currentTabObjects);
  const selectedId = usePaint((state) =>
    state.tab === undefined ? undefined : state.tabs.get(state.tab)?.selectedId,
  );
  const editingTextId = usePaint((state) =>
    state.tab === undefined
      ? undefined
      : state.tabs.get(state.tab)?.editingTextId,
  );
  const {
    setTool,
    setColor,
    setStrokeWidth,
    setFont,
    setFontSizeEm,
    endEditText,
    selectObject,
  } = usePaintActions();

  const selectedObject =
    selectedId === undefined
      ? undefined
      : objects.find((each) => each.id === selectedId);

  const toolColor =
    tool === 'pencil'
      ? pencil.color
      : tool === 'text'
        ? text.color
        : tool === 'rectangle'
          ? rectangle.color
          : undefined;
  const activeColor =
    selectedObject !== undefined && selectedObject.type !== 'image'
      ? selectedObject.color
      : toolColor;
  const activeStrokeWidth =
    selectedObject?.type === 'pencil'
      ? selectedObject.width
      : selectedObject?.type === 'box' && selectedObject.borderWidth > 0
        ? selectedObject.borderWidth
        : tool === 'rectangle'
          ? rectangle.strokeWidth
          : pencil.strokeWidth;
  const activeFont =
    selectedObject?.type === 'box' ? selectedObject.font : text.font;
  const activeFontSizeEm =
    selectedObject?.type === 'box'
      ? selectedObject.fontSizeEm
      : text.fontSizeEm;

  const showStroke =
    tool === 'pencil' ||
    tool === 'rectangle' ||
    selectedObject?.type === 'pencil' ||
    (selectedObject?.type === 'box' && selectedObject.borderWidth > 0);
  const showText =
    tool === 'text' ||
    (selectedObject?.type === 'box' &&
      (selectedObject.borderWidth === 0 ||
        selectedObject.text.length > 0 ||
        editingTextId === selectedObject.id));

  return (
    <aside
      className="paint-sidebar"
      aria-label={strings.paint.toolsLabel}
      onPointerDown={(event) => {
        if (
          !hasImage ||
          clicked(paintKeymap.act, event) === undefined ||
          (event.target instanceof Element &&
            event.target.closest('button') !== null)
        ) {
          return;
        }
        const sidebar = event.currentTarget;
        const rect = sidebar.getBoundingClientRect();
        if (
          event.clientX - rect.left >= sidebar.clientWidth ||
          event.clientY - rect.top >= sidebar.clientHeight
        ) {
          return;
        }
        event.preventDefault();
        endEditText();
        selectObject(undefined);
        onFocusSurface?.();
      }}
    >
      <div
        className="paint-tools"
        role="group"
        aria-label={strings.paint.toolsLabel}
      >
        {paintTools.map((kind) => {
          const active = tool === kind;
          return (
            <button
              key={kind}
              type="button"
              className={`nav-button toggle worded paint-tool-button${active ? ' active' : ''}`}
              {...tip(strings.paint.toolTips[kind])}
              aria-pressed={active}
              disabled={!hasImage}
              onMouseDown={keepFocus}
              onClick={() => setTool(kind)}
            >
              {strings.paint.tools[kind]}
            </button>
          );
        })}
      </div>

      {activeColor !== undefined && (
        <div
          className="paint-grid paint-colors"
          role="group"
          aria-label={strings.paint.colorsLabel}
        >
          {paintPalette.map((swatch) => {
            const active = activeColor.toLowerCase() === swatch.hex;
            return (
              <button
                key={swatch.hex}
                type="button"
                className={`nav-button toggle paint-swatch${active ? ' active' : ''}`}
                {...labelTip(strings.paint.colorTips[swatch.id])}
                aria-pressed={active}
                disabled={!hasImage}
                onMouseDown={keepFocus}
                onClick={() => setColor(swatch.hex)}
              >
                <span
                  className="paint-swatch-fill"
                  style={{ backgroundColor: swatch.hex }}
                />
              </button>
            );
          })}
        </div>
      )}

      {showStroke && (
        <div
          className="paint-grid paint-options"
          role="group"
          aria-label={strings.paint.strokeWidthsLabel}
        >
          {paintStrokeWidths.map((px) => {
            const active = activeStrokeWidth === px;
            return (
              <button
                key={px}
                type="button"
                className={`nav-button toggle worded paint-option-button${active ? ' active' : ''}`}
                {...tip(strings.paint.strokeWidthTip(px))}
                aria-pressed={active}
                disabled={!hasImage}
                onMouseDown={keepFocus}
                onClick={() => setStrokeWidth(px)}
              >
                {strings.paint.strokeWidthFace(px)}
              </button>
            );
          })}
        </div>
      )}

      {showText && (
        <>
          <div
            className="paint-grid paint-options"
            role="group"
            aria-label={strings.paint.fontsLabel}
          >
            {paintFonts.map((kind) => {
              const active = activeFont === kind;
              return (
                <button
                  key={kind}
                  type="button"
                  className={`nav-button toggle worded paint-option-button${active ? ' active' : ''}`}
                  {...tip(strings.paint.fontTips[kind])}
                  aria-pressed={active}
                  disabled={!hasImage}
                  onMouseDown={keepFocus}
                  onClick={() => setFont(kind)}
                >
                  {strings.paint.fonts[kind]}
                </button>
              );
            })}
          </div>
          <div
            className="paint-grid paint-options"
            role="group"
            aria-label={strings.paint.fontSizesLabel}
          >
            {paintFontSizesEm.map((em) => {
              const active = activeFontSizeEm === em;
              return (
                <button
                  key={em}
                  type="button"
                  className={`nav-button toggle worded paint-option-button${active ? ' active' : ''}`}
                  {...tip(strings.paint.fontSizeTip(em))}
                  aria-pressed={active}
                  disabled={!hasImage}
                  onMouseDown={keepFocus}
                  onClick={() => setFontSizeEm(em)}
                >
                  {strings.paint.fontSizeFace(em)}
                </button>
              );
            })}
          </div>
        </>
      )}
    </aside>
  );
}
