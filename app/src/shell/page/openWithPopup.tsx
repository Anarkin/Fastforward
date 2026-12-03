import { closeLabel } from '../../lib/page/closeLabel';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { strings } from '../../lib/shared/strings';
import { onMenuKeyDown } from '../../lib/page/menuControls';
import { MenuItems } from '../../lib/page/menuItems';
import { useDismiss } from '../../lib/page/dismiss';
import { CloseIcon } from '../../lib/page/icons';
import { useModalDialog } from '../../lib/page/modalDialog';
import { useDialogDrag } from '../../lib/page/dialogDrag';
import { useShell, useShellActions } from './store';
import { NamedPath } from '../../lib/page/name';
import { preferredOpening } from './openWith';

export function OpenWithPopup() {
  const shown = useShell((state) => state.choosing);
  const scrolling = useShell((state) => state.scrolling);
  const { openWith, openWithItems } = useShellActions();
  const onClose = useCallback(() => openWith(), [openWith]);
  const popup = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useDismiss(popup, onClose, { byKeyOnly: true });
  const dialog = useModalDialog(popup);
  const drag = useDialogDrag(popup);
  const items = useMemo(
    () =>
      shown === undefined
        ? []
        : openWithItems(shown, {
            x: window.innerWidth / 2,
            y: window.innerHeight / 2,
          }),
    [shown, openWithItems],
  );
  useEffect(() => {
    if (shown === undefined) {
      return;
    }
    const preferred = preferredOpening(shown.facts);
    const enabled = Array.from(
      list.current?.querySelectorAll<HTMLButtonElement>(
        ':scope > .menu-entry > .menu-item:not(:disabled)',
      ) ?? [],
    );
    (
      enabled.find((item) => item.textContent === preferred) ?? enabled.at(0)
    )?.focus();
  }, [shown]);
  if (shown === undefined) {
    return null;
  }
  return (
    <div
      className="backdrop"
      onMouseDown={(event) =>
        event.target === event.currentTarget && event.preventDefault()
      }
    >
      <div
        className="shortcuts-popup open-with-popup"
        ref={popup}
        {...dialog}
        style={drag.style}
        aria-label={strings.openWith.title}
      >
        <div className="shortcuts-title" onPointerDown={drag.onPointerDown}>
          <span>{strings.openWith.title}</span>
          <button className="nav-button" {...closeLabel} onClick={onClose}>
            <CloseIcon />
          </button>
        </div>
        <div className="open-with-body">
          <div className="open-with-path">
            <NamedPath path={shown.path} file={shown.facts.kind === 'file'} />
          </div>
          <div
            ref={list}
            className="menu open-with-menu"
            role="menu"
            onKeyDown={(event) => onMenuKeyDown(event)}
          >
            <div className="menu-separator" />
            <MenuItems items={items} scrolling={scrolling} onClose={onClose} />
          </div>
        </div>
      </div>
    </div>
  );
}
