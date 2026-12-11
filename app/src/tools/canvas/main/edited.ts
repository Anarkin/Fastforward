import { withoutMark } from '../../../components/encodings/shared/byteOrderMarks';
import { isObject, type JsonObject } from '../../../lib/main/json';
import type { BoardEdit, PlacedBox } from '../shared/protocol';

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
import { boardFrom, type BoardRead } from './reading';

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

const lineBreak = /[\r\n]/;

function pointedAt(node: JsonObject, text: string): boolean {
  if (lineBreak.test(text)) {
    return false;
  }
  if (node.type === 'link') {
    if (node.url === text) {
      return false;
    }
    node.url = text;
    return true;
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

function listIn(raw: JsonObject, key: 'nodes' | 'edges'): unknown[] {
  const listed = raw[key];
  if (Array.isArray(listed)) {
    return listed;
  }
  const made: unknown[] = [];
  raw[key] = made;
  return made;
}

function applied(
  raw: JsonObject,
  edit: AppliedEdit,
  newId: () => string,
): string | boolean {
  switch (edit.kind) {
    case 'place': {
      const nodes = listIn(raw, 'nodes');
      let moved = false;
      for (const { id, ...box } of edit.boxes) {
        const node = nodes.find((each) => idOf(each) === id);
        if (
          isObject(node) &&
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
      const nodes = listIn(raw, 'nodes');
      if (!Array.isArray(raw.edges)) {
        raw.edges = [];
      }
      const used = usedIds(raw);
      const ids = edit.files.map(({ file, box }) => {
        const id = uniqueId(used, newId);
        nodes.push({ id, type: 'file', file, ...box });
        return id;
      });
      return ids[0] ?? false;
    }
    case 'delete': {
      const gone = new Set(edit.nodes);
      const cut = new Set(edit.edges);
      const nodes = listIn(raw, 'nodes');
      const edges = listIn(raw, 'edges');
      const keptNodes = nodes.filter((node) => !gone.has(idOf(node) ?? ''));
      const keptEdges = edges.filter(
        (edge) =>
          !(
            cut.has(idOf(edge) ?? '') ||
            (isObject(edge) &&
              (gone.has(String(edge.fromNode)) ||
                gone.has(String(edge.toNode))))
          ),
      );
      if (
        keptNodes.length === nodes.length &&
        keptEdges.length === edges.length
      ) {
        return false;
      }
      raw.nodes = keptNodes;
      raw.edges = keptEdges;
      return true;
    }
    case 'connect': {
      const nodes = listIn(raw, 'nodes');
      const there = (id: string) => nodes.some((each) => idOf(each) === id);
      if (
        edit.fromNode === edit.toNode ||
        !there(edit.fromNode) ||
        !there(edit.toNode)
      ) {
        return false;
      }
      const id = uniqueId(usedIds(raw), newId);
      const { fromNode, fromSide, toNode, toSide } = edit;
      listIn(raw, 'edges').push({ id, fromNode, fromSide, toNode, toSide });
      return id;
    }
    case 'reroute': {
      const edge = listIn(raw, 'edges').find(
        (each) => idOf(each) === edit.edge,
      );
      const there = listIn(raw, 'nodes').some(
        (each) => idOf(each) === edit.node,
      );
      const other = edit.end === 'from' ? 'toNode' : 'fromNode';
      const nodeKey = `${edit.end}Node` as const;
      const sideKey = `${edit.end}Side` as const;
      if (
        !isObject(edge) ||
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
      for (const edge of listIn(raw, 'edges')) {
        if (!isObject(edge) || !chosen.has(idOf(edge) ?? '')) {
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
      const found = listIn(raw, 'nodes').find((each) => idOf(each) === edit.id);
      const edge = listIn(raw, 'edges').find((each) => idOf(each) === edit.id);
      const node = found ?? edge;
      if (isObject(found) && (found.type === 'file' || found.type === 'link')) {
        return pointedAt(found, edit.text);
      }
      const key =
        isObject(node) && (node === edge || node.type === 'group')
          ? 'label'
          : isObject(node) &&
              node.type === 'text' &&
              typeof node.text === 'string'
            ? 'text'
            : undefined;
      if (!isObject(node) || key === undefined) {
        return false;
      }
      if (key === 'label') {
        const current = typeof node.label === 'string' ? node.label : '';
        if (current === edit.text) {
          return false;
        }
        if (edit.text === '') {
          delete node.label;
        } else {
          node.label = edit.text;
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
      for (const [key, chosen] of [
        ['nodes', new Set(edit.nodes)],
        ['edges', new Set(edit.edges)],
      ] as const) {
        for (const item of listIn(raw, key)) {
          if (
            !isObject(item) ||
            !chosen.has(idOf(item) ?? '') ||
            item.color === edit.color
          ) {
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
      const chosen = new Set(edit.nodes);
      const nodes = listIn(raw, 'nodes');
      const moved = nodes.filter((node) => chosen.has(idOf(node) ?? ''));
      const rest = nodes.filter((node) => !chosen.has(idOf(node) ?? ''));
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

export class EditedBoard {
  private raw: JsonObject;
  private readonly layout: Layout;
  private readonly undone: Snapshot[] = [];
  private readonly redone: JsonObject[] = [];
  private undoneBytes = 0;
  private at = 0;
  private revision = 0;
  private savedAt: number | undefined = 0;
  private typing: { readonly id: string; readonly session: number } | undefined;

  constructor(
    text: string,
    private readonly maxUndoneBytes = mostUndoneBytes,
  ) {
    this.layout = layoutOf(text);
    const json = withoutMark(text);
    const parsed: unknown = json.trim() === '' ? {} : JSON.parse(json);
    this.raw = isObject(parsed) ? parsed : {};
  }

  private pushUndone(raw: JsonObject): void {
    const bytes = estimatedBytes(raw);
    this.undone.push({ raw, bytes });
    this.undoneBytes += bytes;
    while (
      this.undone.length > mostUndone ||
      (this.undone.length > 1 && this.undoneBytes > this.maxUndoneBytes)
    ) {
      const dropped = this.undone.shift();
      if (dropped !== undefined) {
        this.undoneBytes -= dropped.bytes;
      }
    }
  }

  read(): BoardRead {
    return boardFrom(this.raw);
  }

  apply(
    edit: AppliedEdit,
    newId: () => string,
  ): { readonly made?: string } | undefined {
    const typing =
      edit.kind === 'text' ? { id: edit.id, session: edit.session } : undefined;
    const joined =
      typing !== undefined &&
      this.typing?.id === typing.id &&
      this.typing.session === typing.session;
    const before = joined ? undefined : structuredClone(this.raw);
    const done = applied(this.raw, edit, newId);
    if (done === false) {
      return undefined;
    }
    this.typing = typing;
    this.revision++;
    if (before === undefined) {
      return {};
    }
    this.pushUndone(before);
    this.redone.length = 0;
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
    this.redone.push(this.raw);
    this.raw = before.raw;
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
    this.pushUndone(this.raw);
    this.raw = after;
    this.at++;
    this.revision++;
    return true;
  }

  changed(): boolean {
    return this.at !== this.savedAt;
  }

  recover(text: string, keepSaved = true): boolean {
    let parsed: unknown;
    try {
      parsed = JSON.parse(withoutMark(text));
    } catch {
      return false;
    }
    if (
      !isObject(parsed) ||
      boardFrom(parsed).kind !== 'board' ||
      written(parsed, this.layout) === this.text()
    ) {
      return false;
    }
    this.pushUndone(this.raw);
    this.redone.length = 0;
    this.raw = parsed;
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
