const collator = new Intl.Collator();

interface TreeFolder {
  readonly name: string;
  readonly folders: Map<string, TreeFolder>;
  readonly files: { readonly name: string; readonly path: string }[];
}

function splitParts(path: string): string[] {
  const parts = path.replace(/\/$/, '').split('/');
  if (path.endsWith('/')) {
    parts.push(`${parts.pop()}/`);
  }
  return parts;
}

function compact(node: TreeFolder): TreeFolder {
  let merged = node;
  while (merged.files.length === 0 && merged.folders.size === 1) {
    const [only] = merged.folders.values();
    merged = { ...only, name: `${merged.name}/${only.name}` };
  }
  return merged;
}

function orderedPaths(paths: readonly string[]): string[] {
  const root: TreeFolder = { name: '', folders: new Map(), files: [] };
  for (const path of new Set(paths)) {
    const parts = splitParts(path);
    const name = parts.pop() ?? path;
    let node = root;
    for (const part of parts) {
      let child = node.folders.get(part);
      if (child === undefined) {
        child = { name: part, folders: new Map(), files: [] };
        node.folders.set(part, child);
      }
      node = child;
    }
    node.files.push({ name, path });
  }
  const result: string[] = [];
  const visit = (node: TreeFolder) => {
    const folders = [...node.folders.values()]
      .map(compact)
      .toSorted((a, b) => collator.compare(a.name, b.name));
    for (const child of folders) {
      visit(child);
    }
    const files = node.files.toSorted((a, b) =>
      collator.compare(a.name, b.name),
    );
    for (const file of files) {
      result.push(file.path);
    }
  };
  visit(root);
  return result;
}

export function nextFileAfterStaging(
  before: readonly string[],
  after: readonly string[],
  selected: string,
): string | undefined {
  if (after.length === 0) {
    return undefined;
  }
  const remaining = new Set(after);
  if (remaining.has(selected)) {
    return selected;
  }
  const orderedBefore = orderedPaths(before);
  const at = orderedBefore.indexOf(selected);
  if (at !== -1) {
    for (let i = at + 1; i < orderedBefore.length; i++) {
      if (remaining.has(orderedBefore[i])) {
        return orderedBefore[i];
      }
    }
    for (let i = at - 1; i >= 0; i--) {
      if (remaining.has(orderedBefore[i])) {
        return orderedBefore[i];
      }
    }
  }
  return orderedPaths(after)[0];
}
