import { gitGroups, gitKeymap } from '../../tools/git/page/keymap';
import { compareKeymap, diffGroups } from '../../tools/diff/page/keymap';
import { everywhereGroups, shellKeymap } from '../shared/keymap';
import {
  usesMacKeys,
  usesWindowsKeys,
  type Binding,
} from '../../lib/shared/keymap';
import { keymap } from '../../lib/page/keymap';
import { strings } from '../../lib/shared/strings';
import {
  backgroundTools,
  toolOrder,
  type BackgroundToolId,
  type ToolId,
} from '../shared/tools';
import {
  commanderGroups,
  commanderKeymap,
} from '../../tools/commander/page/keymap';
import { viewerGroups, viewerKeymap } from '../../tools/viewer/page/keymap';
import { editorGroups, editorKeymap } from '../../tools/editor/page/keymap';
import { canvasGroups, canvasKeymap } from '../../tools/canvas/page/keymap';
import { captureGroups, captureKeymap } from '../../tools/capture/page/keymap';
import { sizerGroups, sizerKeymap } from '../../tools/sizer/page/keymap';
import { httpGroups, httpKeymap } from '../../tools/http/page/keymap';
import { paintGroups, paintKeymap } from '../../tools/paint/page/keymap';
import {
  settingsGroups,
  settingsKeymap,
} from '../../tools/settings/page/keymap';
import {
  terminalGroups,
  terminalKeymap,
} from '../../tools/terminal/page/keymap';

interface ShortcutGroup {
  readonly title: string;
  readonly bindings: readonly Binding<unknown>[];
}

function shortcutGroupsOf<const Group extends string>(
  groups: readonly Group[],
  titles: Readonly<Record<Group, string>>,
  bindings: Readonly<Record<string, Binding<unknown>>>,
): ShortcutGroup[] {
  return groups.map((group) => ({
    title: titles[group],
    bindings: Object.values(bindings).filter(
      (binding) => binding.group === group,
    ),
  }));
}

export type ShortcutEntryId = ToolId | BackgroundToolId | 'everywhere';

export type ShortcutsPart = 'everywhere' | 'background' | 'tabs';

export function shortcutsPartOf(id: ShortcutEntryId): ShortcutsPart {
  if (id === 'everywhere') {
    return 'everywhere';
  }
  return backgroundTools.some((tool) => tool === id) ? 'background' : 'tabs';
}

export interface ShortcutEntry {
  readonly id: ShortcutEntryId;
  readonly title: string;
  readonly groups: readonly ShortcutGroup[];
}

const titles = strings.shortcuts.groups;

const shortcutsOf: Readonly<
  Record<ShortcutEntryId, Omit<ShortcutEntry, 'id'>>
> = {
  everywhere: {
    title: strings.shortcuts.everywhere,
    groups: shortcutGroupsOf(everywhereGroups, titles, {
      ...shellKeymap,
      ...keymap,
    }),
  },
  awake: { title: strings.shortcuts.awake, groups: [] },
  capture: {
    title: strings.shortcuts.capture,
    groups: shortcutGroupsOf(captureGroups, titles, captureKeymap),
  },
  sizer: {
    title: strings.shortcuts.sizer,
    groups: shortcutGroupsOf(sizerGroups, titles, sizerKeymap),
  },
  terminal: {
    title: strings.tools.terminal,
    groups: shortcutGroupsOf(terminalGroups, titles, terminalKeymap),
  },
  commander: {
    title: strings.tools.commander,
    groups: shortcutGroupsOf(commanderGroups, titles, commanderKeymap),
  },
  git: {
    title: strings.tools.git,
    groups: shortcutGroupsOf(gitGroups, titles, gitKeymap),
  },
  viewer: {
    title: strings.shortcuts.viewer,
    groups: shortcutGroupsOf(viewerGroups, titles, viewerKeymap),
  },
  diff: {
    title: strings.shortcuts.diff,
    groups: shortcutGroupsOf(diffGroups, titles, compareKeymap),
  },
  editor: {
    title: strings.shortcuts.editor,
    groups: shortcutGroupsOf(editorGroups, titles, editorKeymap),
  },
  canvas: {
    title: strings.shortcuts.canvas,
    groups: shortcutGroupsOf(canvasGroups, titles, canvasKeymap),
  },
  http: {
    title: strings.shortcuts.http,
    groups: shortcutGroupsOf(httpGroups, titles, httpKeymap),
  },
  paint: {
    title: strings.shortcuts.paint,
    groups: shortcutGroupsOf(paintGroups, titles, paintKeymap),
  },
  settings: {
    title: strings.shortcuts.settings,
    groups: shortcutGroupsOf(settingsGroups, titles, settingsKeymap),
  },
};

export const shortcutEntries: readonly ShortcutEntry[] = (
  ['everywhere', ...toolOrder] as const
).map((id) => ({ id, ...shortcutsOf[id] }));

export function shortcutEntriesFor(
  captureShortcut: string,
  mac = usesMacKeys(),
  windows = usesWindowsKeys(),
  sizerShortcut = 'Ctrl+Shift+Í',
): readonly ShortcutEntry[] {
  const customCapture = !(captureShortcut in captureKeymap.startOrStop.keys);
  const customSizer = !(sizerShortcut in sizerKeymap.open.keys);
  return shortcutEntries.map((entry) => {
    if (entry.id === 'capture' && customCapture) {
      return {
        ...entry,
        groups: entry.groups.map((group) => ({
          ...group,
          bindings: group.bindings.flatMap((binding) =>
            binding !== captureKeymap.startOrStop
              ? [binding]
              : captureShortcut === ''
                ? []
                : [{ ...binding, keys: { [captureShortcut]: true } }],
          ),
        })),
      };
    }
    if (entry.id === 'sizer' && customSizer) {
      return {
        ...entry,
        groups: entry.groups.map((group) => ({
          ...group,
          bindings: group.bindings.flatMap((binding) =>
            binding !== sizerKeymap.open
              ? [binding]
              : sizerShortcut === ''
                ? []
                : [{ ...binding, keys: { [sizerShortcut]: true } }],
          ),
        })),
      };
    }
    if (entry.id === 'commander' && (!windows || !mac)) {
      const deleteAction = strings.actions.deleteItems(
        strings.commander.bin('linux'),
      );
      const emptyBinAction = strings.actions.emptyBin(
        strings.commander.bin('linux'),
      );
      return {
        ...entry,
        groups: entry.groups.map((group) => ({
          ...group,
          bindings: group.bindings.map((binding) => {
            if (binding === commanderKeymap.deleteItems && !windows) {
              return { ...binding, action: deleteAction };
            }
            if (binding === commanderKeymap.emptyBin) {
              return {
                ...binding,
                ...(!windows && { action: emptyBinAction }),
                ...(!mac && { keys: { 'Mod+Shift+Delete': 'always' } }),
              };
            }
            return binding;
          }),
        })),
      };
    }
    if (entry.id === 'terminal' && mac) {
      return {
        ...entry,
        groups: entry.groups.map((group) => ({
          ...group,
          bindings: group.bindings.map((binding) =>
            binding !== terminalKeymap.paste
              ? binding
              : { ...binding, keys: { 'Mod+V': 'always' } },
          ),
        })),
      };
    }
    return entry;
  });
}
