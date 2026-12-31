import * as path from 'node:path';
import type { Size } from '../../../../../lib/shared/geometry';
import {
  unattachedShell,
  type Notice,
  type Page,
  type Tab,
} from '../../../../../shell/main/toolContract';
import type { ToWebview } from '../../../../../shell/shared/protocol';
import { PaintTool } from '../../../../../tools/paint/main/tool';
import type { PaintToWebview } from '../../../../../tools/paint/shared/protocol';

export const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
export const blankBytes = new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10, 255,
]);
export const blankOf = ({ width, height }: Size) =>
  new Uint8Array([...blankBytes, width % 256, height % 256]);
export function harness({
  saveFolder = path.resolve('/downloads'),
  now = new Date(2026, 0, 12, 19, 57, 52),
}: {
  readonly saveFolder?: string;
  readonly now?: Date;
} = {}) {
  const sent: PaintToWebview[] = [];
  const notices: Notice[] = [];
  const copied: Uint8Array[] = [];
  const saved = new Map<string, Uint8Array>();
  const disk = new Map<string, Uint8Array>();
  const watchers = new Map<string, () => void>();
  let clipboardImage:
    | {
        readonly bytes: Uint8Array;
        readonly width: number;
        readonly height: number;
      }
    | undefined;
  let tabs: Tab[] = [];
  let realSize = false;
  let nextId = 1;

  const page: Page = {
    disposed: false,
    post: (message: ToWebview) => {
      if (message.type === 'tool' && message.tool === 'paint') {
        sent.push(message.message);
      }
    },
  };

  const tool = new PaintTool({
    realSize: () => realSize,
    saveRealSize: (next) => {
      realSize = next;
      return Promise.resolve();
    },
    saveFolder: () => saveFolder,
    saveFile: (target, bytes) => {
      const copy = new Uint8Array(bytes);
      saved.set(target, copy);
      disk.set(target, copy);
      return Promise.resolve();
    },
    copyImage: (bytes) => {
      copied.push(new Uint8Array(bytes));
    },
    readClipboardImage: () => Promise.resolve(clipboardImage),
    ensureFolder: () => Promise.resolve(),
    readFile: (target) => {
      const found = disk.get(target);
      if (found === undefined) {
        return Promise.reject(
          Object.assign(new Error('ENOENT'), { code: 'ENOENT' }),
        );
      }
      return Promise.resolve(Buffer.from(found));
    },
    statFile: (target) => {
      const found = disk.get(target);
      if (found === undefined) {
        return Promise.reject(
          Object.assign(new Error('ENOENT'), { code: 'ENOENT' }),
        );
      }
      return Promise.resolve({
        isFile: true,
        size: found.byteLength,
        version: `1:${found.byteLength}`,
      });
    },
    exists: (target) => Promise.resolve(disk.has(target)),
    watch: (target, onChange) => {
      watchers.set(target, onChange);
      return () => watchers.delete(target);
    },
    hiddenParts: () => Promise.resolve([false, false]),
    blankImage: (size) => (size === undefined ? blankBytes : blankOf(size)),
    now: () => now,
  });

  tool.attach({
    ...unattachedShell,
    page: () => page,
    pages: () => [page],
    tabs: () => tabs,
    holds: (_on, tabId) => tabs.some((each) => each.id === tabId),
    open: async (_on, openedTool, roots, reuse) => {
      for (const root of roots) {
        const existing =
          reuse && root !== undefined
            ? tabs.find(
                (each) => each.tool === openedTool && each.root === root,
              )
            : undefined;
        const chosen =
          existing ??
          (() => {
            const created: Tab = {
              id: `t${nextId++}`,
              tool: openedTool,
              ...(root !== undefined && { root }),
            };
            tabs = [...tabs, created];
            return created;
          })();
        await tool.show(page, chosen);
      }
    },
    setRoot: (tabId, root) => {
      tabs = tabs.map((each) => (each.id === tabId ? { ...each, root } : each));
    },
    notice: (_on, notice) => {
      notices.push(notice);
    },
  });

  return {
    touched: (target: string) => watchers.get(target)?.(),
    tool,
    page,
    sent,
    notices,
    copied,
    saved,
    disk,
    setClipboardImage: (next: typeof clipboardImage) => {
      clipboardImage = next;
    },
    tabs: () => tabs,
    closeTab: (tab: Tab) => {
      tabs = tabs.filter((each) => each.id !== tab.id);
      tool.closed(page, tab);
    },
    realSize: () => realSize,
  };
}
