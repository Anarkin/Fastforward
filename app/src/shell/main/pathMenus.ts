import { posix, win32 } from 'node:path';
import { strings } from '../../lib/shared/strings';
import { isCanvasFile } from '../../lib/shared/canvasFiles';
import { isHttpFile } from '../../lib/shared/httpFiles';
import { isPaintFile } from '../../lib/shared/paintFiles';
import { isFolderCommand } from '../../lib/shared/folderCommands';
import { runFolderCommand } from '../../lib/main/folderCommands';
import { isAllowedPath } from '../../lib/main/paths';
import type { PathFacts } from '../../lib/shared/pathFacts';
import type { Sentence } from '../../lib/shared/sentences';
import type { ToHost } from '../shared/protocol';
import type { Notice, Page, Tools } from './toolContract';

export interface PathOpening {
  view(page: Page, file: string): Promise<void>;
  edit(page: Page, file: string): Promise<void>;
  notice(page: Page, notice: Notice): void;
}

export interface PathMenuHost {
  readonly platform?: NodeJS.Platform;
  pathFacts(file: string): Promise<PathFacts>;
  editRefusal(file: string): Promise<Sentence | undefined>;
  cloneInto(folder: string): Promise<void>;
  initRepository(folder: string): Promise<void>;
  openWithSystem?(path: string): Promise<string>;
  shellMenu?(
    files: readonly string[],
    at: { readonly x: number; readonly y: number },
  ): Promise<void>;
}

export async function answerPathFacts(
  page: Page,
  { ask, path }: Extract<ToHost, { type: 'pathFacts' }>,
  host: PathMenuHost,
  allowedShare: (server: string) => boolean = () => false,
): Promise<void> {
  const platform = host.platform ?? process.platform;
  if (
    typeof ask === 'number' &&
    Number.isInteger(ask) &&
    isAllowedPath(path, allowedShare, platform)
  ) {
    page.post({ type: 'pathFacts', ask, facts: await host.pathFacts(path) });
  }
}

async function followLink(
  page: Page,
  path: string,
  facts: PathFacts,
  tools: Pick<Tools, 'commander'>,
  opening: PathOpening,
): Promise<void> {
  if (facts.kind === 'folder') {
    return tools.commander.open(page, [path]);
  }
  if (facts.kind === 'file') {
    return opening.view(page, path);
  }
  if (facts.kind === 'missing') {
    opening.notice(page, {
      level: 'error',
      message: strings.viewer.linkLeadsNowhere(path),
    });
  }
}

export async function runPathCommand(
  page: Page,
  { path, command, x, y }: Extract<ToHost, { type: 'pathCommand' }>,
  host: PathMenuHost,
  tools: Pick<
    Tools,
    'terminal' | 'git' | 'commander' | 'diff' | 'canvas' | 'http' | 'paint'
  >,
  opening: PathOpening,
  allowedShare: (server: string) => boolean = () => false,
): Promise<void> {
  const platform = host.platform ?? process.platform;
  if (!isAllowedPath(path, allowedShare, platform)) {
    return;
  }
  if (command === 'follow') {
    const at = (platform === 'win32' ? win32 : posix).normalize(path);
    if (!isAllowedPath(at, allowedShare, platform)) {
      return;
    }
    return followLink(page, at, await host.pathFacts(at), tools, opening);
  }
  const facts = await host.pathFacts(path);
  const openWithSystem = async (at: string) => {
    const failure = await host.openWithSystem?.(at);
    if (failure !== undefined && failure !== '') {
      opening.notice(page, {
        level: 'error',
        message: strings.commander.openFailed(at, failure),
      });
    }
  };
  if (command === 'openWithSystem' && facts.kind === 'file') {
    return openWithSystem(path);
  }
  if (isFolderCommand(command)) {
    return facts.kind === 'folder'
      ? runFolderCommand(command, path, {
          open: (tool, folder) => tools[tool].open(page, [folder]),
          cloneInto: (folder) => host.cloneInto(folder),
          initRepository: (folder) => host.initRepository(folder),
          openWithSystem,
        })
      : Promise.resolve();
  }
  if (command === 'view' || command === 'edit') {
    if (facts.kind !== 'file') {
      return;
    }
    if (command === 'view') {
      return opening.view(page, path);
    }
    const refusal = await host.editRefusal(path);
    if (refusal !== undefined) {
      opening.notice(page, { level: 'error', message: refusal });
      return;
    }
    return opening.edit(page, path);
  }
  if (command === 'canvas') {
    return facts.kind === 'file' && isCanvasFile(path)
      ? tools.canvas.open(page, [path])
      : Promise.resolve();
  }
  if (command === 'http') {
    return facts.kind === 'file' && isHttpFile(path)
      ? tools.http.open(page, [path])
      : Promise.resolve();
  }
  if (command === 'paint') {
    return facts.kind === 'file' && isPaintFile(path)
      ? tools.paint.open(page, [path])
      : Promise.resolve();
  }
  if (command === 'compare') {
    return facts.kind === 'file'
      ? tools.diff.open(page, [path])
      : Promise.resolve();
  }
  if (command === 'enterArchive') {
    return facts.kind === 'file'
      ? tools.commander.open(page, [path])
      : Promise.resolve();
  }
  if (
    command === 'systemMenu' &&
    (facts.kind === 'folder' || facts.kind === 'file') &&
    Number.isFinite(x) &&
    Number.isFinite(y) &&
    x !== undefined &&
    y !== undefined
  ) {
    await host.shellMenu?.([path], { x, y });
  }
}
