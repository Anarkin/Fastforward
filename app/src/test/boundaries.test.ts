import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  importsOf,
  partOf,
  reachedFrom,
  read,
  sourceFiles,
  sourceFilesOf,
  staticImportsOf,
  toolOf,
  usesOf,
} from './helpers/sourceGraph';

const registries = [
  'shell/shared/tools.ts',
  'shell/page/tools.tsx',
  'shell/page/toolShortcuts.ts',
];

const shellDoors = [
  'shell/main/freshFiles.ts',
  'shell/main/savedTabs.ts',
  'shell/main/storage.ts',
  'shell/main/toolContract.ts',
  'shell/main/userSettings.ts',
  'shell/page/pathMenuButton.tsx',
  'shell/page/store.ts',
  'shell/page/tabZoom.ts',
  'shell/page/textViewSettings.ts',
  'shell/page/toolViews.ts',
  'shell/shared/protocol.ts',
  'shell/shared/tools.ts',
];

function staticCycles(
  files: readonly string[],
  edgesOf: (file: string) => readonly string[] = (file) =>
    staticImportsOf(file).flatMap(sourceFilesOf),
): string[][] {
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const cycles: string[][] = [];
  let nextIndex = 0;

  const visit = (file: string): void => {
    const current = nextIndex++;
    index.set(file, current);
    low.set(file, current);
    stack.push(file);
    onStack.add(file);
    let selfLoop = false;
    for (const target of edgesOf(file)) {
      if (target === file) {
        selfLoop = true;
      }
      if (!index.has(target)) {
        visit(target);
        low.set(file, Math.min(low.get(file) ?? current, low.get(target) ?? 0));
      } else if (onStack.has(target)) {
        low.set(
          file,
          Math.min(low.get(file) ?? current, index.get(target) ?? 0),
        );
      }
    }
    if (low.get(file) === current) {
      const group: string[] = [];
      for (
        let popped = stack.pop();
        popped !== undefined;
        popped = stack.pop()
      ) {
        onStack.delete(popped);
        group.push(popped);
        if (popped === file) {
          break;
        }
      }
      if (group.length > 1 || selfLoop) {
        cycles.push(group.toSorted());
      }
    }
  };

  for (const file of files) {
    if (!index.has(file)) {
      visit(file);
    }
  }
  return cycles;
}

suite('Boundaries', () => {
  test('lets nothing import boot, which builds every part', () => {
    assert.deepStrictEqual(
      sourceFiles
        .filter((file) => !file.startsWith('boot/'))
        .flatMap((file) =>
          importsOf(file)
            .filter((target) => target.startsWith('boot/'))
            .map((target) => `${file} -> ${target}`),
        ),
      [],
    );
  });

  test('lets no tool import another', () => {
    assert.deepStrictEqual(
      sourceFiles.flatMap((file) => {
        const own = toolOf(file);
        return own === undefined
          ? []
          : importsOf(file)
              .filter((target) => ![undefined, own].includes(toolOf(target)))
              .map((target) => `${file} -> ${target}`);
      }),
      [],
    );
  });

  test('lets the library import nothing from boot, the shell, the tools or the components, as every one of them builds on it', () => {
    assert.deepStrictEqual(
      sourceFiles
        .filter((file) => file.startsWith('lib/'))
        .flatMap((file) =>
          importsOf(file)
            .filter((target) => !target.startsWith('lib/'))
            .map((target) => `${file} -> ${target}`),
        ),
      [],
    );
  });

  test('keeps in the library only what several parts use, directly or through other library code, as what one part alone uses belongs to it', () => {
    const parts = new Map<string, Set<string>>();
    for (const file of sourceFiles) {
      const part = partOf(file);
      if (part === undefined) {
        continue;
      }
      const seen = new Set<string>();
      const pending = usesOf(file).filter((target) =>
        target.startsWith('lib/'),
      );
      for (
        let target = pending.pop();
        target !== undefined;
        target = pending.pop()
      ) {
        if (!seen.has(target)) {
          seen.add(target);
          parts.set(target, (parts.get(target) ?? new Set()).add(part));
          pending.push(
            ...usesOf(target).filter((next) => next.startsWith('lib/')),
          );
        }
      }
    }
    assert.deepStrictEqual(
      sourceFiles.filter(
        (file) =>
          file.startsWith('lib/') &&
          !file.endsWith('.d.ts') &&
          (parts.get(file)?.size ?? 0) < 2,
      ),
      [],
    );
  });

  test('lets the shell reach the tools only through its registries, as the app starts them', () => {
    assert.deepStrictEqual(
      sourceFiles
        .filter((file) => file.startsWith('shell/'))
        .filter((file) => !registries.includes(file))
        .flatMap((file) =>
          importsOf(file)
            .filter((target) => toolOf(target) !== undefined)
            .map((target) => `${file} -> ${target}`),
        ),
      [],
    );
  });

  test('lets tools reach the shell only through explicit shell doors, each one used by tools, so shell internals stay private', () => {
    const entered = new Set<string>();
    const unexpected: string[] = [];
    for (const file of sourceFiles.filter((each) =>
      each.startsWith('tools/'),
    )) {
      for (const target of importsOf(file).flatMap(sourceFilesOf)) {
        if (target.startsWith('shell/')) {
          entered.add(target);
          if (!shellDoors.includes(target)) {
            unexpected.push(`${file} -> ${target}`);
          }
        }
      }
    }
    assert.deepStrictEqual(unexpected, []);
    assert.deepStrictEqual(
      shellDoors.filter(
        (door) => !sourceFiles.includes(door) || !entered.has(door),
      ),
      [],
    );
  });

  test('keeps in a shared folder only what both the main process and the page import, directly or through other shared code, as what one side alone imports belongs in the main or the page folder of its part', () => {
    const sides = {
      main: /^(?:boot|(?:lib|shell|tools\/[^/]+|components\/[^/]+)\/main)\//,
      page: /^(?:lib|shell|tools\/[^/]+|components\/[^/]+)\/page\//,
    };
    const shared = sourceFiles.filter((file) =>
      /^(?:lib|shell|tools\/[^/]+|components\/[^/]+)\/shared\//.test(file),
    );
    assert.deepStrictEqual(
      Object.fromEntries(
        Object.entries(sides).map(([side, pattern]) => {
          const reached = reachedFrom(
            sourceFiles.filter((file) => pattern.test(file)),
          );
          return [side, shared.filter((file) => !reached.has(file))];
        }),
      ),
      { main: [], page: [] },
    );
  });

  test('keeps no static import cycles anywhere in the app', () => {
    const synthetic = (edges: Readonly<Record<string, readonly string[]>>) =>
      staticCycles(Object.keys(edges), (file) => edges[file] ?? []);
    assert.deepStrictEqual(synthetic({ a: ['b'], b: ['c'], c: [] }), []);
    assert.deepStrictEqual(synthetic({ a: ['b'], b: ['a'] }), [['a', 'b']]);
    assert.deepStrictEqual(synthetic({ a: ['b'], b: ['c'], c: ['a'] }), [
      ['a', 'b', 'c'],
    ]);
    assert.deepStrictEqual(synthetic({ a: ['a'], b: ['a'] }), [['a']]);

    const code = sourceFiles.filter((file) => /\.tsx?$/.test(file));
    assert.deepStrictEqual(staticCycles(code), []);
  });

  test('lets boot alone import 7-Zip, so the commander reaches archives only through a reader of its own, which another could replace', () => {
    const sevenZip = /^tools\/commander\/main\/sevenZip/;
    assert.deepStrictEqual(
      sourceFiles.filter(
        (file) =>
          !sevenZip.test(file) &&
          importsOf(file).some((imported) => sevenZip.test(imported)),
      ),
      ['boot/commanderHost.ts'],
    );
  });

  test('lets boot alone import ExifTool, so the commander reaches media metadata only through an interface of its own, which another could replace', () => {
    const exifTool = /^tools\/commander\/main\/exifTool/;
    assert.deepStrictEqual(
      sourceFiles.filter(
        (file) =>
          !exifTool.test(file) &&
          importsOf(file).some((imported) => exifTool.test(imported)),
      ),
      ['boot/commanderHost.ts'],
    );
  });

  test('loads node-pty only in ptyHost, the utility process of the shells, so a crash in its native code or a flood of output can neither stop nor slow the window and the other tools', () => {
    assert.deepStrictEqual(
      sourceFiles.filter((file) => /['"]node-pty['"]/.test(read(file))),
      ['tools/terminal/main/ptyHost.ts'],
    );
  });
});
