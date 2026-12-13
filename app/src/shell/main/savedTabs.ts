import { sameRoot } from '../../lib/main/paths';
import { isObject } from '../../lib/main/json';
import { isTool, type ToolId } from '../shared/tools';

export interface FileVersion {
  readonly rev: string;
  readonly file: string;
}

export interface Compared {
  readonly old: string;
  readonly new: string;
  readonly oldVersion?: FileVersion;
  readonly newVersion?: FileVersion;
}

export interface SavedTab {
  readonly id: string;
  readonly tool: ToolId;
  readonly root?: string;
  readonly compare?: Compared;
  readonly version?: FileVersion;
  readonly pinned?: true;
}

function isFileVersion(value: unknown): value is FileVersion {
  return (
    isObject(value) &&
    typeof value.rev === 'string' &&
    typeof value.file === 'string'
  );
}

function isCompared(value: unknown): value is Compared {
  return (
    isObject(value) &&
    typeof value.old === 'string' &&
    typeof value.new === 'string' &&
    (value.oldVersion === undefined || isFileVersion(value.oldVersion)) &&
    (value.newVersion === undefined || isFileVersion(value.newVersion))
  );
}

const sameVersion = (
  a: FileVersion | undefined,
  b: FileVersion | undefined,
): boolean => a?.rev === b?.rev && a?.file === b?.file;

function isSavedTab(value: unknown): value is SavedTab {
  return (
    isObject(value) &&
    typeof value.id === 'string' &&
    isTool(value.tool) &&
    (value.root === undefined || typeof value.root === 'string') &&
    (value.compare === undefined || isCompared(value.compare)) &&
    (value.version === undefined || isFileVersion(value.version)) &&
    (value.pinned === undefined || value.pinned === true)
  );
}

export function savedTabOf(value: unknown): SavedTab | undefined {
  if (isObject(value) && value.tool === 'git' && value.compare !== undefined) {
    return savedTabOf({ ...value, tool: 'diff' });
  }
  if (isObject(value) && value.tool === 'commander') {
    const { view, edit, ...rest } = value;
    if (view === true && edit === undefined) {
      return savedTabOf({ ...rest, tool: 'viewer' });
    }
    if (edit === true && view === undefined) {
      return savedTabOf({ ...rest, tool: 'editor' });
    }
  }
  return isSavedTab(value) &&
    !Object.hasOwn(value, 'view') &&
    !Object.hasOwn(value, 'edit')
    ? value
    : undefined;
}

const toolsOfOneTab: ReadonlySet<ToolId> = new Set(['settings']);

export function showsSame(
  tab: SavedTab,
  wanted: Omit<SavedTab, 'id'>,
): boolean {
  const { root, ...rest } = wanted;
  return (
    (root !== undefined ||
      wanted.compare !== undefined ||
      toolsOfOneTab.has(wanted.tool)) &&
    (tab.root === undefined
      ? root === undefined
      : root !== undefined && sameRoot(tab.root, root)) &&
    sameTab(tab, {
      ...rest,
      id: tab.id,
      ...(tab.root !== undefined && { root: tab.root }),
      ...(tab.pinned === true && { pinned: true as const }),
    })
  );
}

export function sameTab(a: SavedTab, b: SavedTab | undefined): boolean {
  return (
    b !== undefined &&
    a.id === b.id &&
    a.tool === b.tool &&
    a.root === b.root &&
    a.compare?.old === b.compare?.old &&
    a.compare?.new === b.compare?.new &&
    sameVersion(a.compare?.oldVersion, b.compare?.oldVersion) &&
    sameVersion(a.compare?.newVersion, b.compare?.newVersion) &&
    sameVersion(a.version, b.version) &&
    a.pinned === b.pinned
  );
}
