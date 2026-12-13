import { gitGroups, gitKeymap } from '../../tools/git/page/keymap';
import { compareKeymap, diffGroups } from '../../tools/diff/page/keymap';
import { everywhereGroups, shellKeymap } from '../shared/keymap';
import type { Binding } from '../../lib/shared/keymap';
import { keymap } from '../../lib/page/keymap';
import { strings } from '../../lib/shared/strings';
import type { BackgroundToolId, ToolSection } from '../shared/tools';
import {
  commanderGroups,
  commanderKeymap,
} from '../../tools/commander/page/keymap';
import { viewerGroups, viewerKeymap } from '../../tools/viewer/page/keymap';
import { editorGroups, editorKeymap } from '../../tools/editor/page/keymap';
import { canvasGroups, canvasKeymap } from '../../tools/canvas/page/keymap';
import { captureGroups, captureKeymap } from '../../tools/capture/page/keymap';
import { httpGroups, httpKeymap } from '../../tools/http/page/keymap';
import { paintGroups, paintKeymap } from '../../tools/paint/page/keymap';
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

export type ShortcutEntryId = ToolSection | BackgroundToolId | 'everywhere';

export interface ShortcutEntry {
  readonly id: ShortcutEntryId;
  readonly title: string;
  readonly groups: readonly ShortcutGroup[];
}

const titles = strings.shortcuts.groups;

export const shortcutEntries: readonly ShortcutEntry[] = [
  {
    id: 'everywhere',
    title: strings.shortcuts.everywhere,
    groups: shortcutGroupsOf(everywhereGroups, titles, {
      ...shellKeymap,
      ...keymap,
    }),
  },
  {
    id: 'awake',
    title: strings.shortcuts.awake,
    groups: [],
  },
  {
    id: 'terminal',
    title: strings.tools.terminal,
    groups: shortcutGroupsOf(terminalGroups, titles, terminalKeymap),
  },
  {
    id: 'commander',
    title: strings.tools.commander,
    groups: shortcutGroupsOf(commanderGroups, titles, commanderKeymap),
  },
  {
    id: 'git',
    title: strings.tools.git,
    groups: shortcutGroupsOf(gitGroups, titles, gitKeymap),
  },
  {
    id: 'viewer',
    title: strings.shortcuts.viewer,
    groups: shortcutGroupsOf(viewerGroups, titles, viewerKeymap),
  },
  {
    id: 'diff',
    title: strings.shortcuts.diff,
    groups: shortcutGroupsOf(diffGroups, titles, compareKeymap),
  },
  {
    id: 'editor',
    title: strings.shortcuts.editor,
    groups: shortcutGroupsOf(editorGroups, titles, editorKeymap),
  },
  {
    id: 'canvas',
    title: strings.shortcuts.canvas,
    groups: shortcutGroupsOf(canvasGroups, titles, canvasKeymap),
  },
  {
    id: 'http',
    title: strings.shortcuts.http,
    groups: shortcutGroupsOf(httpGroups, titles, httpKeymap),
  },
  {
    id: 'paint',
    title: strings.shortcuts.paint,
    groups: shortcutGroupsOf(paintGroups, titles, paintKeymap),
  },
  {
    id: 'capture',
    title: strings.shortcuts.capture,
    groups: shortcutGroupsOf(captureGroups, titles, captureKeymap),
  },
];

export function shortcutEntriesFor(
  captureShortcut: string,
): readonly ShortcutEntry[] {
  if (captureShortcut in captureKeymap.startOrStop.keys) {
    return shortcutEntries;
  }
  return shortcutEntries.map((entry) =>
    entry.id !== 'capture'
      ? entry
      : {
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
        },
  );
}
