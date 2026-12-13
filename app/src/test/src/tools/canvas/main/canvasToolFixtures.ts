import * as assert from 'node:assert';
import type { ToWebview } from '../../../../../shell/shared/protocol';
import type { Page, Tab } from '../../../../../shell/main/toolContract';
import { CanvasTool } from '../../../../../tools/canvas/main/tool';
import type { CanvasToWebview } from '../../../../../tools/canvas/shared/protocol';
import { fakeShell } from '../../commander/main/fakeShell';
import type { RecoveryCopies } from '../../../../../lib/main/recoveryCopies';
import type { Timer } from '../../../../../lib/main/timer';

export class CanvasPage implements Page {
  readonly messages: CanvasToWebview[] = [];
  disposed = false;

  post(message: ToWebview): void {
    if (message.type === 'tool' && message.tool === 'canvas') {
      this.messages.push(message.message);
    }
  }
}

export const file = '/boards/plan.canvas';

export const saveFolder = '/saves';

const madeAt = new Date(2026, 11, 13, 9, 50, 27);

class ReadOnly extends Error {}

export const link = (id: string, url: string) => ({
  id,
  type: 'link',
  url,
  x: 0,
  y: 0,
  width: 70,
  height: 36,
});

export interface Gates {
  saving?: Promise<void> | undefined;
  reading?: Promise<void> | undefined;
  readBack?: Promise<void> | undefined;
  readNodeFile?: ((file: string) => Promise<void> | undefined) | undefined;
  saves: number;
  refused?: boolean;
  showGrid?: boolean;
  saveShowGrid?: ((shown: boolean) => Promise<void>) | undefined;
}

export function gate(): {
  readonly closed: Promise<void>;
  readonly open: () => void;
} {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  return { closed: promise, open: () => resolve(undefined) };
}

export const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

export function canvas(
  files: Record<string, string>,
  sizes: Record<string, number> = {},
  readOnly: readonly string[] = [],
  gates: Gates = { saves: 0 },
  recovery?: RecoveryCopies,
  timer?: Timer,
  titleOf?: (url: string) => Promise<string | undefined>,
) {
  const saved: [string, string][] = [];
  const madeFolders: string[] = [];
  const watched = new Map<string, () => void>();
  let made = 0;
  const titled: string[] = [];
  const tool = new CanvasTool({
    files: {
      realPath: (name) => Promise.resolve(name),
      isFolder: () => Promise.resolve(false),
      readHead: async (name, bytes) => {
        await gates.readNodeFile?.(name);
        const text = files[name];
        if (text === undefined) {
          throw Object.assign(new Error('gone'), { code: 'ENOENT' });
        }
        return Buffer.from(text).subarray(0, bytes);
      },
      codePage: () => Promise.resolve('utf-8'),
    },
    titleOf:
      titleOf ??
      ((url) => {
        titled.push(url);
        return Promise.resolve(
          url.includes('nameless') ? undefined : `Title of ${url}`,
        );
      }),
    watch: (name, onChange) => {
      watched.set(name, onChange);
      return () => watched.delete(name);
    },
    saveFile: async (name, bytes) => {
      gates.saves++;
      await gates.saving;
      if (readOnly.includes(name)) {
        throw new ReadOnly(name);
      }
      const text = new TextDecoder().decode(bytes);
      saved.push([name, text]);
      files[name] = text;
    },
    showsGrid: () => gates.showGrid ?? false,
    saveShowGrid: (shown) => {
      if (gates.saveShowGrid !== undefined) {
        return gates.saveShowGrid(shown);
      }
      gates.showGrid = shown;
      return Promise.resolve();
    },
    readOnly: (error) => error instanceof ReadOnly,
    newId: () => (++made === 1 ? 'made' : `made${made}`),
    sizeOf: (name) =>
      name in files
        ? Promise.resolve(sizes[name] ?? files[name]?.length ?? 0)
        : Promise.reject(Object.assign(new Error('gone'), { code: 'ENOENT' })),
    readFile: async (name) => {
      await gates.reading;
      const text = files[name];
      await gates.readBack;
      if (text === undefined) {
        throw Object.assign(new Error('gone'), { code: 'ENOENT' });
      }
      return Buffer.from(text);
    },
    ...(recovery !== undefined && { recovery }),
    ...(timer !== undefined && { timer }),
    saveFolder: () => saveFolder,
    ensureFolder: (folder) => {
      madeFolders.push(folder);
      return Promise.resolve();
    },
    exists: (name) => Promise.resolve(name in files),
    now: () => madeAt,
  });
  const page = new CanvasPage();
  const shell = fakeShell(page);
  tool.attach({
    ...shell.shell,
    holds: (shownIn, held) =>
      gates.refused !== true && shell.shell.holds(shownIn, held),
  });
  const changed = async (name: string) => {
    watched.get(name)?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  return {
    tool,
    page,
    saved,
    madeFolders,
    watched,
    changed,
    titled,
    ...shell,
  };
}

export const tab: Tab = { id: '7', tool: 'canvas', root: file };

export const node = {
  id: 'a',
  type: 'text',
  x: 0,
  y: 0,
  width: 70,
  height: 36,
  text: 'Idea',
};

export const board = (page: CanvasPage) => {
  const last = page.messages.findLast((each) => each.type === 'board');
  assert.ok(last?.type === 'board' && 'board' in last);
  return last;
};
