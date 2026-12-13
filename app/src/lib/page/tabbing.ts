import { keymap } from './keymap';
import { keyPressed } from './shortcuts';

const tabbingAttribute = 'data-tabbing';

export function setTabbing(
  doc:
    | {
        readonly documentElement?: {
          toggleAttribute(name: string, force?: boolean): void;
        };
      }
    | null
    | undefined,
  active: boolean,
): void {
  doc?.documentElement?.toggleAttribute(tabbingAttribute, active);
}

export function watchTabbing(doc: Document = document): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
    if (keyPressed(keymap.dialogFocus, event) !== undefined) {
      setTabbing(doc, true);
    }
  };
  const onPointerDown = () => setTabbing(doc, false);
  doc.addEventListener('keydown', onKeyDown, true);
  doc.addEventListener('pointerdown', onPointerDown, true);
  return () => {
    doc.removeEventListener('keydown', onKeyDown, true);
    doc.removeEventListener('pointerdown', onPointerDown, true);
  };
}
