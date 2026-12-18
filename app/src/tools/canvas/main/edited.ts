import { withoutMark } from '../../../components/encodings/shared/byteOrderMarks';
import { isObject, type JsonObject } from '../../../lib/main/json';
import { maxLookedPathLength } from '../../../lib/shared/partLooks';
import { farthestPlace, maxBoardBytes } from '../shared/board';
import {
  longestBoardUrl,
  mostBoardItems,
  type BoardEdit,
  type PlacedBox,
} from '../shared/protocol';

type AppliedEdit =
  | BoardEdit
  | {
      readonly kind: 'files';
      readonly files: readonly {
        readonly file: string;
        readonly box: PlacedBox;
      }[];
    };
import { layoutOf, written, type Layout } from './layout';
import { boardFrom, boardIndexFrom, type BoardRead } from './reading';

const mostUndone = 500;

const mostUndoneBytes = 64 * 1024 * 1024;

interface Snapshot {
  readonly raw: JsonObject;
  readonly bytes: number;
}

function estimatedBytes(value: unknown): number {
  let total = 0;
  const stack: unknown[] = [value];
  while (stack.length > 0) {
    const current = stack.pop();
    if (typeof current === 'string') {
      total += current.length * 2 + 16;
    } else if (typeof current === 'number' || typeof current === 'boolean') {
      total += 8;
    } else if (Array.isArray(current)) {
      total += 32;
      for (const item of current) {
        stack.push(item);
      }
    } else if (isObject(current)) {
      total += 32;
      for (const [key, item] of Object.entries(current)) {
        total += key.length * 2 + 16;
        stack.push(item);
      }
    } else {
      total += 8;
    }
  }
  return total;
}

const hasFileExtension = /(?:^|[/\\])[^/\\]+\.[^/\\.\s]+$/;

function fileTarget(
  text: string,
  currentFile: unknown,
  currentSubpath: unknown,
): { readonly file: string; readonly subpath?: string } {
  if (typeof currentFile === 'string' && currentFile.length > 0) {
    if (currentFile.includes('#')) {
      if (text === currentFile) {
        return { file: currentFile };
      }
      if (text.startsWith(`${currentFile}#`)) {
        return { file: currentFile, subpath: text.slice(currentFile.length) };
      }
      if (typeof currentSubpath !== 'string' && currentFile.startsWith(text)) {
        return { file: text };
      }
    } else if (
      typeof currentSubpath === 'string' &&
      /[/\\]/.test(currentSubpath) &&
      text.startsWith(`${currentFile}#`)
    ) {
      return { file: currentFile, subpath: text.slice(currentFile.length) };
    }
  }
  for (
    let mark = text.indexOf('#');
    mark >= 0;
    mark = text.indexOf('#', mark + 1)
  ) {
    if (hasFileExtension.test(text.slice(0, mark))) {
      return { file: text.slice(0, mark), subpath: text.slice(mark) };
    }
  }
  const afterFolder =
    Math.max(text.lastIndexOf('/'), text.lastIndexOf('\\')) + 1;
  const mark = text.indexOf('#', afterFolder);
  return mark < 0
    ? { file: text }
    : { file: text.slice(0, mark), subpath: text.slice(mark) };
}

const idOf = (item: unknown): string | undefined =>
  isObject(item) && typeof item.id === 'string' ? item.id : undefined;

const maxIdAttempts = 64;

function usedIds(raw: JsonObject): Set<string> {
  const ids = new Set<string>();
  for (const key of ['nodes', 'edges'] as const) {
    const listed = raw[key];
    if (!Array.isArray(listed)) {
      continue;
    }
    for (const item of listed) {
      const id = idOf(item);
      if (id !== undefined) {
        ids.add(id);
      }
    }
  }
  return ids;
}

function uniqueId(used: Set<string>, newId: () => string): string {
  let base = '';
  for (let attempt = 0; attempt < maxIdAttempts; attempt++) {
    const candidate = newId();
    if (attempt === 0) {
      base = candidate;
    }
    if (candidate.length > 0 && !used.has(candidate)) {
      used.add(candidate);
      return candidate;
    }
  }
  const prefix = base.length > 0 ? base : 'id';
  for (let suffix = 1; ; suffix++) {
    const candidate = `${prefix}-${suffix}`;
    if (!used.has(candidate)) {
      used.add(candidate);
      return candidate;
    }
  }
}

const disallowedTarget = /[\0\r\n]/;

function pointedAt(node: JsonObject, text: string): boolean {
  if (disallowedTarget.test(text)) {
    return false;
  }
  if (node.type === 'link') {
    if (text.length > longestBoardUrl || node.url === text) {
      return false;
    }
    node.url = text;
    return true;
  }
  if (text.length > maxLookedPathLength) {
    return false;
  }
  const { file, subpath } = fileTarget(text, node.file, node.subpath);
  if (node.file === file && node.subpath === subpath) {
    return false;
  }
  node.file = file;
  if (subpath === undefined) {
    delete node.subpath;
  } else {
    node.subpath = subpath;
  }
  return true;
}

function existingListIn(raw: JsonObject, key: 'nodes' | 'edges'): unknown[] {
  const listed = raw[key];
  return Array.isArray(listed) ? listed : [];
}

function listIn(raw: JsonObject, key: 'nodes' | 'edges'): unknown[] {
  const listed = raw[key];
  if (Array.isArray(listed)) {
    return listed;
  }
  const made: unknown[] = [];
  raw[key] = made;
  return made;
}

const boxInBounds = (box: PlacedBox): boolean =>
  Number.isSafeInteger(box.x) &&
  Math.abs(box.x) <= farthestPlace &&
  Number.isSafeInteger(box.y) &&
  Math.abs(box.y) <= farthestPlace &&
  Number.isSafeInteger(box.width) &&
  box.width >= 1 &&
  box.width <= farthestPlace &&
  Number.isSafeInteger(box.height) &&
  box.height >= 1 &&
  box.height <= farthestPlace;

function applied(
  raw: JsonObject,
  edit: AppliedEdit,
  newId: () => string,
): string | boolean {
  const indexed = boardIndexFrom(raw);
  switch (edit.kind) {
    case 'place': {
      let moved = false;
      for (const { id, ...box } of edit.boxes) {
        const node = indexed.nodes.get(id);
        if (
          node !== undefined &&
          (node.x !== box.x ||
            node.y !== box.y ||
            node.width !== box.width ||
            node.height !== box.height)
        ) {
          node.x = box.x;
          node.y = box.y;
          node.width = box.width;
          node.height = box.height;
          moved = true;
        }
      }
      return moved;
    }
    case 'add': {
      const nodes = listIn(raw, 'nodes');
      if (!Array.isArray(raw.edges)) {
        raw.edges = [];
      }
      const id = uniqueId(usedIds(raw), newId);
      const { type, x, y, width, height } = edit.node;
      if (type === 'group') {
        nodes.unshift({ id, type, x, y, width, height });
      } else {
        nodes.push({ id, type, text: '', x, y, width, height });
      }
      return id;
    }
    case 'link': {
      const nodes = listIn(raw, 'nodes');
      if (!Array.isArray(raw.edges)) {
        raw.edges = [];
      }
      const id = uniqueId(usedIds(raw), newId);
      nodes.push({ id, type: 'link', url: edit.url, ...edit.box });
      return id;
    }
    case 'files': {
      const validFiles = edit.files.filter(({ box }) => boxInBounds(box));
      if (validFiles.length === 0) {
        return false;
      }
      const nodes = listIn(raw, 'nodes');
      if (!Array.isArray(raw.edges)) {
        raw.edges = [];
      }
      const used = usedIds(raw);
      const ids = validFiles.map(({ file, box }) => {
        const id = uniqueId(used, newId);
        nodes.push({ id, type: 'file', file, ...box });
        return id;
      });
      return ids[0] ?? false;
    }
    case 'delete': {
      const goneIds = new Set(edit.nodes.filter((id) => indexed.nodes.has(id)));
      const goneNodes = new Set(
        [...goneIds].flatMap((id) => {
          const found = indexed.nodes.get(id);
          return found === undefined ? [] : [found];
        }),
      );
      const cutEdges = new Set<JsonObject>();
      for (const id of edit.edges) {
        const found = indexed.edges.get(id);
        if (found !== undefined) {
          cutEdges.add(found);
        }
      }
      if (goneIds.size > 0) {
        for (const edge of indexed.edges.values()) {
          if (
            (typeof edge.fromNode === 'string' && goneIds.has(edge.fromNode)) ||
            (typeof edge.toNode === 'string' && goneIds.has(edge.toNode))
          ) {
            cutEdges.add(edge);
          }
        }
      }
      if (goneNodes.size === 0 && cutEdges.size === 0) {
        return false;
      }
      if (goneNodes.size > 0) {
        const nodes = existingListIn(raw, 'nodes');
        raw.nodes = nodes.filter(
          (node) => !isObject(node) || !goneNodes.has(node),
        );
      }
      if (cutEdges.size > 0) {
        const edges = existingListIn(raw, 'edges');
        raw.edges = edges.filter(
          (edge) => !isObject(edge) || !cutEdges.has(edge),
        );
      }
      return true;
    }
    case 'connect': {
      if (
        edit.fromNode === edit.toNode ||
        !indexed.nodes.has(edit.fromNode) ||
        !indexed.nodes.has(edit.toNode)
      ) {
        return false;
      }
      const id = uniqueId(usedIds(raw), newId);
      const { fromNode, fromSide, toNode, toSide } = edit;
      listIn(raw, 'edges').push({ id, fromNode, fromSide, toNode, toSide });
      return id;
    }
    case 'reroute': {
      const edge = indexed.edges.get(edit.edge);
      const there = indexed.nodes.has(edit.node);
      const other = edit.end === 'from' ? 'toNode' : 'fromNode';
      const nodeKey = `${edit.end}Node` as const;
      const sideKey = `${edit.end}Side` as const;
      if (
        edge === undefined ||
        !there ||
        edge[other] === edit.node ||
        (edge[nodeKey] === edit.node && edge[sideKey] === edit.side)
      ) {
        return false;
      }
      edge[nodeKey] = edit.node;
      edge[sideKey] = edit.side;
      return true;
    }
    case 'ends': {
      const chosen = new Set(edit.edges);
      let changed = false;
      for (const id of chosen) {
        const edge = indexed.edges.get(id);
        if (edge === undefined) {
          continue;
        }
        for (const [key, value, unsaid] of [
          ['fromEnd', edit.fromEnd, 'none'],
          ['toEnd', edit.toEnd, 'arrow'],
        ] as const) {
          const now = edge[key] ?? unsaid;
          if (now === value) {
            continue;
          }
          changed = true;
          if (value === unsaid) {
            delete edge[key];
          } else {
            edge[key] = value;
          }
        }
      }
      return changed;
    }
    case 'text': {
      const found = indexed.nodes.get(edit.id);
      const edge = indexed.edges.get(edit.id);
      const node = found ?? edge;
      if (
        found !== undefined &&
        (found.type === 'file' || found.type === 'link')
      ) {
        return pointedAt(found, edit.text);
      }
      const key =
        node !== undefined && (node === edge || node.type === 'group')
          ? 'label'
          : node !== undefined &&
              node.type === 'text' &&
              typeof node.text === 'string'
            ? 'text'
            : undefined;
      if (node === undefined || key === undefined) {
        return false;
      }
      if (key === 'label') {
        const label = edit.text.replaceAll(/[\r\n]+/g, ' ');
        const current = typeof node.label === 'string' ? node.label : '';
        if (current === label) {
          return false;
        }
        if (label === '') {
          delete node.label;
        } else {
          node.label = label;
        }
        return true;
      }
      if (node[key] === edit.text) {
        return false;
      }
      node[key] = edit.text;
      return true;
    }
    case 'color': {
      let changed = false;
      for (const [entries, chosen] of [
        [indexed.nodes, new Set(edit.nodes)],
        [indexed.edges, new Set(edit.edges)],
      ] as const) {
        for (const id of chosen) {
          const item = entries.get(id);
          if (item === undefined || item.color === edit.color) {
            continue;
          }
          changed = true;
          if (edit.color === undefined) {
            delete item.color;
          } else {
            item.color = edit.color;
          }
        }
      }
      return changed;
    }
    case 'order': {
      const chosen = new Set<JsonObject>();
      for (const id of edit.nodes) {
        const found = indexed.nodes.get(id);
        if (found !== undefined) {
          chosen.add(found);
        }
      }
      if (chosen.size === 0) {
        return false;
      }
      const nodes = existingListIn(raw, 'nodes');
      const moved = nodes.filter((node) => isObject(node) && chosen.has(node));
      const rest = nodes.filter((node) => !isObject(node) || !chosen.has(node));
      const ordered =
        edit.to === 'front' ? [...rest, ...moved] : [...moved, ...rest];
      if (ordered.every((node, at) => node === nodes[at])) {
        return false;
      }
      raw.nodes = ordered;
      return true;
    }
    default:
      return edit satisfies never;
  }
}

export interface Checkpoint {
  readonly revision: number;
  readonly text: string;
}

function itemCountOf(raw: JsonObject): number {
  return (
    existingListIn(raw, 'nodes').length + existingListIn(raw, 'edges').length
  );
}

function growthBoundOf(edit: AppliedEdit): number {
  switch (edit.kind) {
    case 'text':
      return Buffer.byteLength(edit.text, 'utf8') * 6 + 64;
    case 'link':
      return Buffer.byteLength(edit.url, 'utf8') * 6 + 256;
    case 'files':
      return edit.files.reduce(
        (sum, { file }) => sum + Buffer.byteLength(file, 'utf8') * 6 + 256,
        0,
      );
    case 'add':
    case 'connect':
      return 512;
    case 'place':
      return edit.boxes.length * 64 + 256;
    case 'color':
      return (edit.nodes.length + edit.edges.length) * 32 + 256;
    case 'delete':
    case 'reroute':
    case 'ends':
    case 'order':
      return 256;
    default:
      return edit satisfies never;
  }
}

export class EditedBoard {
  private raw: JsonObject;
  private readonly layout: Layout;
  private readonly undone: Snapshot[] = [];
  private readonly redone: Snapshot[] = [];
  private undoneBytes = 0;
  private redoneBytes = 0;
  private approxBytes: number;
  private at = 0;
  private revision = 0;
  private savedAt: number | undefined = 0;
  private typing: { readonly id: string; readonly session: number } | undefined;
  private capped = false;

  constructor(
    text: string,
    private readonly maxUndoneBytes = mostUndoneBytes,
    private readonly maxBytes = maxBoardBytes,
    private readonly maxItems = mostBoardItems,
  ) {
    this.layout = layoutOf(text);
    const json = withoutMark(text);
    const parsed: unknown = json.trim() === '' ? {} : JSON.parse(json);
    this.raw = isObject(parsed) ? parsed : {};
    this.approxBytes = Buffer.byteLength(text, 'utf8');
  }

  private pushSnapshot(
    stack: Snapshot[],
    raw: JsonObject,
    totalBytes: number,
  ): number {
    const bytes = estimatedBytes(raw);
    stack.push({ raw, bytes });
    let nextBytes = totalBytes + bytes;
    while (
      stack.length > mostUndone ||
      (stack.length > 1 && nextBytes > this.maxUndoneBytes)
    ) {
      const dropped = stack.shift();
      if (dropped !== undefined) {
        nextBytes -= dropped.bytes;
      }
    }
    return nextBytes;
  }

  private pushUndone(raw: JsonObject): void {
    this.undoneBytes = this.pushSnapshot(this.undone, raw, this.undoneBytes);
  }

  private pushRedone(raw: JsonObject): void {
    this.redoneBytes = this.pushSnapshot(this.redone, raw, this.redoneBytes);
  }

  private clearRedone(): void {
    this.redone.length = 0;
    this.redoneBytes = 0;
  }

  wasCapped(): boolean {
    return this.capped;
  }

  read(): BoardRead {
    return boardFrom(this.raw);
  }

  apply(
    edit: AppliedEdit,
    newId: () => string,
  ): { readonly made?: string } | undefined {
    this.capped = false;
    const typing =
      edit.kind === 'text' ? { id: edit.id, session: edit.session } : undefined;
    const joined =
      typing !== undefined &&
      this.typing?.id === typing.id &&
      this.typing.session === typing.session;
    const growth = growthBoundOf(edit);
    const checkBytes = this.approxBytes + growth > this.maxBytes;
    const itemsBefore = itemCountOf(this.raw);
    const snapshot =
      !joined || checkBytes ? structuredClone(this.raw) : undefined;
    const done = applied(this.raw, edit, newId);
    if (done === false) {
      return undefined;
    }
    const itemsAfter = itemCountOf(this.raw);
    const exceedsItems = itemsAfter > this.maxItems && itemsAfter > itemsBefore;
    let exceedsBytes = false;
    if (checkBytes && snapshot !== undefined) {
      const bytesAfter = Buffer.byteLength(
        written(this.raw, this.layout),
        'utf8',
      );
      const bytesBefore = Buffer.byteLength(
        written(snapshot, this.layout),
        'utf8',
      );
      if (bytesAfter > this.maxBytes && bytesAfter > bytesBefore) {
        exceedsBytes = true;
      } else {
        this.approxBytes = bytesAfter;
      }
    } else {
      this.approxBytes += growth;
    }
    if (exceedsItems || exceedsBytes) {
      if (snapshot !== undefined) {
        this.raw = snapshot;
      }
      this.capped = true;
      return undefined;
    }
    this.typing = typing;
    this.revision++;
    if (joined || snapshot === undefined) {
      return {};
    }
    this.pushUndone(snapshot);
    this.clearRedone();
    if (this.savedAt !== undefined && this.savedAt > this.at) {
      this.savedAt = undefined;
    }
    this.at++;
    return typeof done === 'string' ? { made: done } : {};
  }

  undo(): boolean {
    this.typing = undefined;
    const before = this.undone.pop();
    if (before === undefined) {
      return false;
    }
    this.undoneBytes -= before.bytes;
    this.pushRedone(this.raw);
    this.raw = before.raw;
    this.approxBytes = this.maxBytes;
    this.at--;
    this.revision++;
    return true;
  }

  redo(): boolean {
    this.typing = undefined;
    const after = this.redone.pop();
    if (after === undefined) {
      return false;
    }
    this.redoneBytes -= after.bytes;
    this.pushUndone(this.raw);
    this.raw = after.raw;
    this.approxBytes = this.maxBytes;
    this.at++;
    this.revision++;
    return true;
  }

  changed(): boolean {
    return this.at !== this.savedAt;
  }

  recover(text: string, keepSaved = true): boolean {
    const recoveredBytes = Buffer.byteLength(text, 'utf8');
    if (recoveredBytes > this.maxBytes) {
      return false;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(withoutMark(text));
    } catch {
      return false;
    }
    if (
      !isObject(parsed) ||
      itemCountOf(parsed) > this.maxItems ||
      boardFrom(parsed).kind !== 'board'
    ) {
      return false;
    }
    const nextText = written(parsed, this.layout);
    const nextBytes = Buffer.byteLength(nextText, 'utf8');
    if (nextBytes > this.maxBytes || nextText === this.text()) {
      return false;
    }
    this.pushUndone(this.raw);
    this.clearRedone();
    this.raw = parsed;
    this.approxBytes = nextBytes;
    this.typing = undefined;
    if (!keepSaved) {
      this.savedAt = undefined;
    }
    this.at++;
    this.revision++;
    return true;
  }

  text(): string {
    return written(this.raw, this.layout);
  }

  checkpoint(): Checkpoint {
    return { revision: this.revision, text: this.text() };
  }

  saved({ revision }: Checkpoint): void {
    if (revision !== this.revision) {
      this.savedAt = undefined;
      return;
    }
    this.typing = undefined;
    this.savedAt = this.at;
  }
}
