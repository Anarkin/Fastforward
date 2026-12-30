import * as fs from 'node:fs';
import * as path from 'node:path';
import { mainOptions, webviewOptions } from '../../../esbuild.config.mts';

export const source = path.join(__dirname, '..', '..');
export const appFolder = path.join(source, '..');

export const testFiles = fs
  .readdirSync(path.join(__dirname, '..'), {
    recursive: true,
    encoding: 'utf8',
  })
  .map((file) => file.replaceAll('\\', '/'))
  .filter((file) => /\.tsx?$/.test(file));

export function mirrored(folder: string, under: string): boolean {
  return ['', '.ts', '.tsx'].some((extension) =>
    fs.existsSync(path.join(under, `${folder}${extension}`)),
  );
}

export const sourceFiles = fs
  .readdirSync(source, { recursive: true, encoding: 'utf8' })
  .map((file) => file.replaceAll('\\', '/'))
  .filter(
    (file) =>
      !file.startsWith('test/') && /\.(ts|tsx|css|html|json)$/.test(file),
  );

const texts = new Map<string, string>();
const imports = new Map<string, readonly string[]>();
const uses = new Map<string, readonly string[]>();

export function read(file: string): string {
  let text = texts.get(file);
  if (text === undefined) {
    text = fs.readFileSync(path.join(source, file), 'utf8');
    texts.set(file, text);
  }
  return text;
}

function resolveSpecs(
  file: string,
  matches: Iterable<RegExpExecArray>,
): string[] {
  return [...matches].map(([, spec = '']) =>
    path.posix.normalize(path.posix.join(path.posix.dirname(file), spec)),
  );
}

function staticImportsIn(file: string, text: string): string[] {
  return resolveSpecs(file, [
    ...text.matchAll(/from '(\.{1,2}\/[^']+)'/g),
    ...text.matchAll(/^import '(\.{1,2}\/[^']+)';/gm),
  ]);
}

export function importsIn(file: string, text: string): string[] {
  return resolveSpecs(file, [
    ...text.matchAll(/from '(\.{1,2}\/[^']+)'/g),
    ...text.matchAll(/import\('(\.{1,2}\/[^']+?)(?:\.js)?'\)/g),
    ...text.matchAll(/^import '(\.{1,2}\/[^']+)';/gm),
  ]);
}

export function importsOf(file: string): string[] {
  let found = imports.get(file);
  if (found === undefined) {
    found = importsIn(file, read(file));
    imports.set(file, found);
  }
  return [...found];
}

const staticImports = new Map<string, readonly string[]>();

export function staticImportsOf(file: string): string[] {
  let found = staticImports.get(file);
  if (found === undefined) {
    found = staticImportsIn(file, read(file));
    staticImports.set(file, found);
  }
  return [...found];
}

export function toolOf(file: string): string | undefined {
  return /^tools\/([^/]+)\//.exec(file)?.[1];
}

export function componentOf(file: string): string | undefined {
  return /^components\/([^/]+)\//.exec(file)?.[1];
}

export const components = fs.readdirSync(path.join(source, 'components'));

export const sourceAndHelperFiles = [
  ...sourceFiles,
  ...testFiles
    .filter((file) => !/\.test\.tsx?$/.test(file))
    .map((file) => `test/${file}`),
];

export function filesAmong(files: readonly string[], target: string): string[] {
  return [target, `${target}.ts`, `${target}.tsx`].filter((file) =>
    files.includes(file),
  );
}

const sourceSet = new Set(sourceFiles);

export function sourceFilesOf(target: string): string[] {
  return [target, `${target}.ts`, `${target}.tsx`].filter((file) =>
    sourceSet.has(file),
  );
}

export function reachedFrom(roots: readonly string[]): ReadonlySet<string> {
  const reached = new Set<string>();
  const visit = (file: string): void => {
    if (reached.has(file)) {
      return;
    }
    reached.add(file);
    for (const target of importsOf(file).flatMap(sourceFilesOf)) {
      visit(target);
    }
  };
  for (const root of roots) {
    visit(root);
  }
  return reached;
}

const nonWorkerEntries = new Set([
  'main',
  'preload',
  'capturePreload',
  'sizerPreload',
  'webview',
  'captureOverlay',
  'sizerOverlay',
  'opening',
  'pdfWorker',
  'pdfViewer',
]);

function recordEntries(entries: unknown): [string, string][] {
  if (
    typeof entries !== 'object' ||
    entries === null ||
    Array.isArray(entries)
  ) {
    return [];
  }
  return Object.entries(entries).flatMap(([name, target]) =>
    typeof target === 'string' &&
    target.startsWith('src/') &&
    !nonWorkerEntries.has(name)
      ? [[`${name}.js`, target.slice(4)]]
      : [],
  );
}

const workerEntries: ReadonlyMap<string, string> = new Map([
  ...recordEntries(mainOptions(false).entryPoints),
  ...recordEntries(webviewOptions(false).entryPoints),
]);

export function usesOf(file: string): string[] {
  let found = uses.get(file);
  if (found === undefined) {
    const workers = [
      ...new Set(
        [...read(file).matchAll(/['"`](\w+\.js)['"`]/g)].flatMap(([, name]) => {
          const worker =
            name === undefined ? undefined : workerEntries.get(name);
          return worker !== undefined && sourceSet.has(worker) ? [worker] : [];
        }),
      ),
    ];
    found = [...importsOf(file).flatMap(sourceFilesOf), ...workers];
    uses.set(file, found);
  }
  return [...found];
}

export function partOf(file: string): string | undefined {
  return /^(?:boot|shell|tools\/[^/]+|components\/[^/]+)/.exec(file)?.[0];
}
