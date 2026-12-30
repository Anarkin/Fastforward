import { addNotice } from '../shared/notices';
import { fileColorsOf } from '../../lib/page/fileColors';
import { knownWith } from '../../lib/page/pathLooks';
import type { TabInfo, ToWebview } from '../shared/protocol';
import { menuIn } from './openedMenu';
import { withPopup } from './popups';
import { windowConfirming } from './confirming';
import type { ShellSource } from './state';

function zoomsIn(
  { tabs, zooms }: ShellSource,
  shown: readonly TabInfo[],
): ShellSource['zooms'] {
  const kept = [...zooms].filter(([id]) => {
    const tool = shown.find((tab) => tab.id === id)?.tool;
    return (
      tool !== undefined && tool === tabs?.find((tab) => tab.id === id)?.tool
    );
  });
  return kept.length === zooms.size ? zooms : new Map(kept);
}

export function received(
  state: ShellSource,
  message: ToWebview,
  noticeId: () => number,
): Partial<ShellSource> {
  switch (message.type) {
    case 'windows':
      return { windows: message.windows };
    case 'tearsOff':
      return { tearsOff: message.allowed };
    case 'tabVisit':
      return { visit: message.visit };
    case 'tabs':
      return {
        tabs: message.tabs,
        active: message.active,
        zooms: zoomsIn(state, message.tabs),
        menu:
          menuIn(state.menu, message.active) === undefined
            ? undefined
            : state.menu,
        ...(message.active !== state.active && { pathMenu: undefined }),
      };
    case 'dateFormat':
      return { dateFormat: message.format };
    case 'fileColors':
      return { fileColors: fileColorsOf(message.groups) };
    case 'partLooks': {
      const partLooks = knownWith(state.partLooks, message.looks);
      return partLooks === state.partLooks ? {} : { partLooks };
    }
    case 'scrolling':
      return {
        scrolling: {
          wheelRows: message.wheelRows,
          smooth: message.smooth,
          smoothSnap: message.smoothSnap,
        },
      };
    case 'hints':
      return {
        tipDelay: message.tipDelay,
        characterTipDelay: message.characterTipDelay,
        noticeTimes: message.noticeTimes,
      };
    case 'textView':
      return { textView: message.view };
    case 'imageView':
      return { imageView: message.view };
    case 'captureShortcut':
      return { captureShortcut: message.shortcut };
    case 'sizerShortcut':
      return { sizerShortcut: message.shortcut };
    case 'notice':
      return {
        notices: addNotice(state.notices, {
          id: noticeId(),
          level: message.level,
          message: message.message,
          shownAt: performance.now(),
        }),
      };
    case 'update':
      return { update: message.status };
    case 'about':
      return { about: message };
    case 'terminalCommand':
      return { installsCommand: message.installable };
    case 'confirmCloseTab': {
      const tab = state.tabs?.find((each) => each.id === message.tab);
      return tab === undefined
        ? {}
        : {
            confirming: { kind: 'unsavedTab', tab },
            popups: withPopup(state.popups, 'confirm', true),
          };
    }
    case 'confirmCloseWindow':
    case 'confirmQuit':
      return {
        confirming: windowConfirming(message),
        popups: withPopup(state.popups, 'confirm', true),
      };
    case 'openWith':
      return {
        choosing: message,
        popups: withPopup(state.popups, 'openWith', true),
      };
    default:
      return {};
  }
}
