import { useLayoutEffect, useRef } from 'react';
import { keyPressed } from '../../../lib/page/shortcuts';
import type { Box } from '../../../lib/shared/geometry';
import { strings } from '../../../lib/shared/strings';
import {
  boxTextPadding,
  handlePosition,
  isResizableObject,
  objectBounds,
  resizeHandles,
  type BoxObject,
  type PaintObject,
} from '../shared/objects';
import { paintKeymap } from './keymap';
import { resolveFontSpec } from './render';

export function PaintStageOverlay({
  cssScale,
  textDraftRect,
  selectedObject,
  editingBox,
  onChangeText,
  onEndEdit,
  onCommitBlur,
}: {
  readonly cssScale: number;
  readonly textDraftRect: Box | undefined;
  readonly selectedObject: PaintObject | undefined;
  readonly editingBox: BoxObject | undefined;
  readonly onChangeText: (id: string, text: string) => void;
  readonly onEndEdit: () => void;
  readonly onCommitBlur: () => void;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const editingId = editingBox?.id;

  useLayoutEffect(() => {
    const input = textareaRef.current;
    if (input === null || editingId === undefined) {
      return;
    }
    input.focus({ preventScroll: true });
    const end = input.value.length;
    input.setSelectionRange(end, end);
  }, [editingId]);

  const selectionRect: Box | undefined =
    selectedObject === undefined
      ? undefined
      : isResizableObject(selectedObject)
        ? {
            left: selectedObject.x,
            top: selectedObject.y,
            width: selectedObject.width,
            height: selectedObject.height,
          }
        : objectBounds(selectedObject);

  const editSpec =
    editingBox === undefined
      ? undefined
      : resolveFontSpec(editingBox.font, editingBox.fontSizeEm);
  const editPad =
    editingBox === undefined ? 0 : boxTextPadding(editingBox.borderWidth);

  return (
    <>
      {textDraftRect !== undefined && (
        <div
          className="paint-selection"
          style={{
            left: `${textDraftRect.left * cssScale}px`,
            top: `${textDraftRect.top * cssScale}px`,
            width: `${Math.max(1, textDraftRect.width * cssScale)}px`,
            height: `${Math.max(1, textDraftRect.height * cssScale)}px`,
          }}
        />
      )}
      {selectionRect !== undefined && (
        <div
          className="paint-selection"
          style={{
            left: `${selectionRect.left * cssScale}px`,
            top: `${selectionRect.top * cssScale}px`,
            width: `${Math.max(1, selectionRect.width * cssScale)}px`,
            height: `${Math.max(1, selectionRect.height * cssScale)}px`,
          }}
        />
      )}
      {isResizableObject(selectedObject) &&
        editingBox?.id !== selectedObject.id &&
        resizeHandles.map((handle) => {
          const pos = handlePosition(selectedObject, handle);
          return (
            <div
              key={handle}
              className="paint-handle"
              data-handle={handle}
              style={{
                left: `${pos.x * cssScale}px`,
                top: `${pos.y * cssScale}px`,
              }}
            />
          );
        })}
      {editingBox !== undefined && editSpec !== undefined && (
        <textarea
          ref={textareaRef}
          className="paint-text-input"
          aria-label={strings.paint.textInputLabel}
          value={editingBox.text}
          spellCheck={false}
          style={{
            left: `${(editingBox.x + editPad) * cssScale}px`,
            top: `${(editingBox.y + editPad) * cssScale}px`,
            width: `${Math.max(2, editingBox.width - editPad * 2)}px`,
            height: `${Math.max(2, editingBox.height - editPad * 2)}px`,
            fontFamily: editSpec.family,
            fontSize: `${editSpec.sizePx}px`,
            lineHeight: `${editSpec.lineHeightPx}px`,
            transform: cssScale === 1 ? undefined : `scale(${cssScale})`,
            transformOrigin: '0 0',
            color: editingBox.color,
            whiteSpace: editingBox.autoWidth === true ? 'pre' : 'pre-wrap',
          }}
          onChange={(event) => onChangeText(editingBox.id, event.target.value)}
          onKeyDown={(event) => {
            if (keyPressed(paintKeymap.stopTyping, event) !== undefined) {
              event.preventDefault();
              event.stopPropagation();
              onEndEdit();
            }
          }}
          onBlur={onCommitBlur}
        />
      )}
    </>
  );
}
