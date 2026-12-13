import { type WindowInfo } from '../shared/protocol';
import type { ContextMenuItem } from '../../lib/page/contextMenuItem';
import { strings } from '../../lib/shared/strings';
import { folderTools, tools, type ToolId } from '../shared/tools';

export function tabMenuItems(
  tab: string,
  pinned: boolean,
  alone: boolean,
  windows: readonly WindowInfo[],
  pin: (tab: string, pinned: boolean) => void,
  move: (tab: string, window?: string) => void,
): ContextMenuItem[] {
  return [
    {
      label: pinned ? strings.tabs.unpin : strings.tabs.pin,
      onClick: () => pin(tab, !pinned),
    },
    {
      label: strings.tabs.moveToNewWindow,
      disabled: alone,
      onClick: () => move(tab),
    },
    {
      label: strings.tabs.moveToWindow,
      disabled: windows.length === 0,
      submenu: windows.map((window) => ({
        label: window.name,
        onClick: () => move(tab, window.id),
      })),
    },
  ];
}

export const newTabTrigger = '.tab-add';

const startsWithoutFile: ReadonlySet<ToolId> = new Set([
  ...folderTools,
  'editor',
  'canvas',
  'http',
  'paint',
  'settings',
]);

const newTabTools = tools.filter((tool) => startsWithoutFile.has(tool));

export function newTabItems(
  items: Partial<Record<ToolId, readonly ContextMenuItem[]>>,
  onNewTab: (tool: ToolId) => void,
): ContextMenuItem[] {
  return newTabTools.map((tool) => {
    const label = strings.tools[tool];
    const icon = tool;
    const submenu = items[tool];
    return submenu === undefined
      ? { label, icon, onClick: () => onNewTab(tool) }
      : { label, icon, submenu };
  });
}
