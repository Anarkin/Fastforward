import { useLayoutEffect, useRef } from 'react';
import { keyPressed } from '../../../lib/page/shortcuts';
import type { Box } from '../../../lib/shared/geometry';
import { strings } from '../../../lib/shared/strings';
import {
  boxTextPadding,
  isResizableObject,
  objectBounds,
  type BoxObject,
  type PaintObject,
  type ResizeHandle,
} from '../shared/objects';
import { paintKeymap } from './keymap';
import { resolveFontSpec } from './render';
import { ResizeFrame } from './resizeFrame';

export function PaintStageOverlay({
  cssScale,
  framed,
  textDraftRect,
  selectedObject,
  editingBox,
  onHandleDown,
  onChangeText,
  onEndEdit,
  onCommitBlur,
}: {
  readonly cssScale: number;
  readonly framed: (area: Box) => Box;
  readonly textDraftRect: Box | undefined;
  readonly selectedObject: PaintObject | undefined;
  readonly editingBox: BoxObject | undefined;
  readonly onHandleDown: (
    event: React.PointerEvent<HTMLDivElement>,
    handle: ResizeHandle,
  ) => void;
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

  const editSpec =
    editingBox === undefined
      ? undefined
      : resolveFontSpec(editingBox.font, editingBox.fontSizeEm);
  const editPad =
    editingBox === undefined ? 0 : boxTextPadding(editingBox.borderWidth);

  return (
    <>
      {textDraftRect !== undefined && (
        <ResizeFrame className="paint-selection" area={framed(textDraftRect)} />
      )}
      {selectedObject !== undefined && (
        <ResizeFrame
          className="paint-selection"
          area={framed(objectBounds(selectedObject))}
          onHandleDown={
            isResizableObject(selectedObject) &&
            editingBox?.id !== selectedObject.id
              ? onHandleDown
              : undefined
          }
        />
      )}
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
