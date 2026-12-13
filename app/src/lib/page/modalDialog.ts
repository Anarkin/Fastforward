import { useLayoutEffect } from 'react';
import { keymap } from './keymap';
import { keyPressed } from './shortcuts';
import { setTabbing } from './tabbing';

const tabStops =
  'button:not(:disabled):not([tabindex="-1"]), a[href]:not([tabindex="-1"]), input:not(:disabled):not([tabindex="-1"]), textarea:not(:disabled):not([tabindex="-1"]), [tabindex]:not([tabindex="-1"])';

function trapFocus(event: React.KeyboardEvent<HTMLElement>): void {
  const step = keyPressed(keymap.dialogFocus, event);
  if (step === undefined) {
    return;
  }
  const dialog = event.currentTarget;
  const stops = Array.from(dialog.querySelectorAll<HTMLElement>(tabStops));
  const current = stops.findIndex(
    (stop) => stop === dialog.ownerDocument.activeElement,
  );
  if (current === -1 || current === (step === 1 ? stops.length - 1 : 0)) {
    event.preventDefault();
    stops.at(step === 1 ? 0 : -1)?.focus();
  }
}

export function dialogHoldsFocus(document: Document): boolean {
  return document.activeElement?.closest('[role="dialog"]') != null;
}

export function useModalDialog(dialog: React.RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const element = dialog.current;
    const previous = element?.ownerDocument.activeElement;
    setTabbing(element?.ownerDocument, false);
    element?.focus();
    return () => {
      const active = element?.ownerDocument.activeElement;
      if (
        previous instanceof HTMLElement &&
        (!active ||
          active === element?.ownerDocument.body ||
          element?.contains(active))
      ) {
        previous.focus();
      }
    };
  }, [dialog]);
  return {
    role: 'dialog',
    'aria-modal': true,
    tabIndex: -1,
    onKeyDown: trapFocus,
  } as const;
}
