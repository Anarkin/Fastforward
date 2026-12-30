import * as assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import * as esbuild from 'esbuild';
import { suite, test } from 'vitest';
import { mainOptions, webviewOptions } from '../../../esbuild.config.mts';

const appFolder = path.join(__dirname, '..', '..', '..');

interface ModuleFileMatcher {
  readonly patterns: readonly string[];
}

interface FileMatchers {
  readonly excludedExts: string;
  getNodeModuleFileMatcher(
    appDir: string,
    destination: string,
    macroExpander: (text: string) => string,
    platformOptions: object,
    packager: object,
  ): ModuleFileMatcher;
  FileMatcher: new (
    from: string,
    to: string,
    macroExpander: (text: string) => string,
    patterns: readonly string[],
  ) => object;
}

interface NodeModuleCopyHelpers {
  NodeModuleCopyHelper: new (
    matcher: object,
    packager: object,
  ) => {
    collectNodeModules(
      module: { readonly dir: string; readonly name: string },
      excludedExtensions: readonly string[],
      destination: string,
    ): Promise<string[]>;
  };
}

const unexpanded = (text: string) => text;

async function packedFilesOf(moduleFolder: string): Promise<string[]> {
  const load = createRequire(__filename);
  const builderLib = path.join(appFolder, 'node_modules', 'app-builder-lib');
  const matchers: FileMatchers = load(
    path.join(builderLib, 'out', 'fileMatcher.js'),
  );
  const { NodeModuleCopyHelper }: NodeModuleCopyHelpers = load(
    path.join(builderLib, 'out', 'util', 'NodeModuleCopyHelper.js'),
  );
  const { build } = JSON.parse(
    fs.readFileSync(path.join(appFolder, 'package.json'), 'utf8'),
  );
  const platformKeys: Partial<Record<NodeJS.Platform, string>> = {
    win32: 'win',
    darwin: 'mac',
  };
  const platformOptions = build[platformKeys[process.platform] ?? 'linux'];
  const packager = {
    config: build,
    debugLogger: { isEnabled: false },
    appInfo: { type: 'module' },
    getWorkspaceRoot: () => Promise.resolve(appFolder),
  };
  const { patterns } = matchers.getNodeModuleFileMatcher(
    appFolder,
    'app',
    unexpanded,
    platformOptions,
    packager,
  );
  const name = path
    .relative(path.join(appFolder, 'node_modules'), moduleFolder)
    .replaceAll('\\', '/');
  const destination = path.join('node_modules', name);
  const helper = new NodeModuleCopyHelper(
    new matchers.FileMatcher(moduleFolder, destination, unexpanded, patterns),
    packager,
  );
  return helper.collectNodeModules(
    { dir: moduleFolder, name },
    [
      '.o',
      '.obj',
      ...matchers.excludedExts.split(',').map((extension) => `.${extension}`),
      '.pdb',
      ...(process.platform === 'win32' ? [] : ['.dll', '.exe']),
    ],
    destination,
  );
}

type Built = esbuild.BuildResult<{ write: false; metafile: true }>;

const releaseBuilds = new Map<string, Promise<Built>>();

function releaseBuild(
  options: 'mainOptions' | 'webviewOptions',
): Promise<Built> {
  let built = releaseBuilds.get(options);
  if (built === undefined) {
    built = esbuild.build({
      ...(options === 'mainOptions' ? mainOptions(true) : webviewOptions(true)),
      absWorkingDir: appFolder,
      write: false,
      metafile: true,
      logLevel: 'silent',
    });
    releaseBuilds.set(options, built);
  }
  return built;
}

function outputOf(built: Built, file: string): string {
  const output = built.outputFiles.find(
    (each) => each.path === path.join(appFolder, file),
  );
  assert.ok(output, file);
  return output.text;
}

suite('Release build', { timeout: 30_000 }, () => {
  test('keeps the names of functions and their lines, as the stack traces in the log of the app are read without source maps', async () => {
    const [main, webview] = await Promise.all([
      releaseBuild('mainOptions'),
      releaseBuild('webviewOptions'),
    ]);
    assert.ok(
      outputOf(main, 'dist/main.js').includes('\nfunction watchesRecursively('),
      'main.js',
    );
    assert.ok(
      outputOf(webview, 'dist/webview.js').includes('\nfunction App('),
      'webview.js',
    );
  });

  test('loads the grammars, markdown-it, DOMPurify, Mermaid, xterm.js and PDF.js only once a file, preview or terminal needs them, and bundles the WebAssembly of the Oniguruma engine nowhere, as the worker of the colors fetches it as onig.wasm, a file of its own', async () => {
    const { outputs } = (await releaseBuild('webviewOptions')).metafile;
    const loaded = new Set<string>();
    const load = (output: string) => {
      if (loaded.has(output)) {
        return;
      }
      loaded.add(output);
      for (const { path: imported, kind } of outputs[output].imports) {
        if (kind === 'import-statement') {
          load(imported);
        }
      }
    };
    load('dist/webview.js');
    const lazy = [
      '@shikijs/langs/',
      'markdown-it/',
      'dompurify/',
      'mermaid/',
      '@xterm/xterm/lib/',
      '@xterm/addon-webgl/',
      '@xterm/addon-unicode-graphemes/',
      'pdfjs-dist/',
    ];
    const bundled = (files: Iterable<string>) =>
      lazy.filter((name) =>
        [...files].some((file) =>
          Object.keys(outputs[file].inputs).some((input) =>
            input.startsWith(`node_modules/${name}`),
          ),
        ),
      );
    assert.deepStrictEqual(bundled(Object.keys(outputs)), lazy);
    assert.deepStrictEqual(bundled(loaded), []);
    assert.deepStrictEqual(
      Object.keys(outputs).filter((file) =>
        Object.keys(outputs[file].inputs).some((input) =>
          input.includes('engine-oniguruma/dist/wasm'),
        ),
      ),
      [],
    );
  });

  test('keeps the styles of PDF.js out of the stylesheet of the page, in a sheet of their own a PDF shown loads, as every element the app draws was matched against their 370 nested rules, which took more than half of the time a screen of the diff took to restyle', async () => {
    const { outputs } = (await releaseBuild('webviewOptions')).metafile;
    const ofPdfJs = (file: string) =>
      Object.keys(outputs[file]?.inputs ?? {}).filter((input) =>
        input.startsWith('node_modules/pdfjs-dist/'),
      );
    assert.deepStrictEqual(ofPdfJs('dist/webview.css'), []);
    assert.deepStrictEqual(ofPdfJs('dist/pdfViewer.css'), [
      'node_modules/pdfjs-dist/web/pdf_viewer.css',
    ]);
  });

  test('loads electron-updater and request network modules dynamically so startup never parses them before needed', async () => {
    const main = await releaseBuild('mainOptions');
    const { outputs } = main.metafile;
    for (const moduleName of [
      'electron-updater',
      'node:dns/promises',
      'node:http',
      'node:https',
      'node:zlib',
    ]) {
      const moduleImports = outputs['dist/main.js'].imports.filter(
        (imported) => imported.path === moduleName,
      );
      assert.ok(moduleImports.length > 0, moduleName);
      assert.deepStrictEqual(
        moduleImports.map((imported) => ({
          external: imported.external,
          kind: imported.kind,
        })),
        moduleImports.map(() => ({ external: true, kind: 'dynamic-import' })),
        moduleName,
      );
    }
    const loaded: Record<string, unknown> = await import('electron-updater');
    const defaultExport = loaded.default;
    const directDescriptor = Object.getOwnPropertyDescriptor(
      loaded,
      'autoUpdater',
    );
    const defaultDescriptor =
      typeof defaultExport === 'object' && defaultExport !== null
        ? Object.getOwnPropertyDescriptor(defaultExport, 'autoUpdater')
        : undefined;
    assert.ok(
      directDescriptor !== undefined || defaultDescriptor !== undefined,
      'electron-updater exposes autoUpdater',
    );
    assert.ok(
      outputOf(main, 'dist/main.js').includes('autoUpdaterFrom('),
      'main.js resolves CJS default namespace for electron-updater',
    );
  });

  test('leaves node-pty out of the bundle, unpacked from the asar and not rebuilt, as Electron loads its native modules and runs its helpers only from files on disk, and its prebuilt modules need no rebuild', async () => {
    const { outputs } = (await releaseBuild('mainOptions')).metafile;
    assert.deepStrictEqual(
      Object.values(outputs).flatMap((output) =>
        Object.keys(output.inputs).filter((input) =>
          input.startsWith('node_modules/node-pty/'),
        ),
      ),
      [],
    );
    assert.ok(
      outputs['dist/ptyHost.js'].imports.some(
        (imported) => imported.path === 'node-pty' && imported.external,
      ),
    );
    const { build } = JSON.parse(
      fs.readFileSync(path.join(appFolder, 'package.json'), 'utf8'),
    );
    assert.ok(build.asarUnpack.includes('node_modules/node-pty/**'));
    assert.strictEqual(build.npmRebuild, false);
  });

  test('bundles the git starter, the commit reader, the counter of folder sizes, the hasher of duplicate files, the searcher of regular expressions and the thread of the menu of Windows next to the main bundle, importing only modules of Node, as they are read from the asar and run from their text in a worker thread, where nothing else can be loaded, the counter and the menu loading koffi from where it is unpacked', async () => {
    const { outputs } = (await releaseBuild('mainOptions')).metafile;
    for (const file of [
      'dist/gitSpawner.js',
      'dist/commitReader.js',
      'dist/sizeWorker.js',
      'dist/searchWorker.js',
      'dist/hashWorker.js',
      'dist/patternWorker.js',
      'dist/shellMenuWorker.js',
      'dist/windowsComWorker.js',
      'dist/hotkeyWorker.js',
      'dist/resizeWatchWorker.js',
    ]) {
      const worker = outputs[file];
      assert.ok(worker, file);
      assert.deepStrictEqual(
        worker.imports.filter(
          (imported) =>
            !imported.external || !imported.path.startsWith('node:'),
        ),
        [],
        file,
      );
    }
  });

  test('copies and moves files only in a process of its own, bundled next to the main bundle and importing only modules of Node, the main bundle holding none of it, so a copy stuck on a share or a crash in it holds up neither the window nor its folders', async () => {
    const { outputs } = (await releaseBuild('mainOptions')).metafile;
    const engine = 'src/tools/commander/main/transfer.ts';
    const host = outputs['dist/transferHost.js'];
    assert.ok(host);
    assert.deepStrictEqual(
      host.imports.filter(
        (imported) => !imported.external || !imported.path.startsWith('node:'),
      ),
      [],
    );
    assert.ok(Object.keys(host.inputs).includes(engine));
    assert.ok(!Object.keys(outputs['dist/main.js'].inputs).includes(engine));
  });

  test('bundles Windows STA COM known-folder and cloud-file helpers in worker threads rather than the main bundle', async () => {
    const { outputs } = (await releaseBuild('mainOptions')).metafile;
    const worker = outputs['dist/windowsComWorker.js'];
    assert.ok(worker);
    const workerInputs = Object.keys(worker.inputs);
    const mainInputs = Object.keys(outputs['dist/main.js'].inputs);
    for (const file of [
      'src/tools/commander/main/windowsKnownFoldersIn.ts',
      'src/tools/commander/main/windowsCloudFilesIn.ts',
      'src/tools/commander/main/windowsRecycleBinIn.ts',
    ]) {
      assert.ok(workerInputs.includes(file), `expected ${file} in worker`);
      assert.ok(!mainInputs.includes(file), `unexpected ${file} in main`);
    }
    for (const forbidden of [
      'src/tools/commander/main/windowsCom.ts',
      'src/tools/commander/main/windowsComIn.ts',
      'src/tools/commander/main/windowsKnownFolders.ts',
      'src/tools/commander/main/windowsCloudFiles.ts',
    ]) {
      assert.ok(
        !mainInputs.includes(forbidden),
        `unexpected ${forbidden} in main`,
      );
    }
  });

  test('leaves koffi out of the bundle and unpacked from the asar with the native module of each platform, which it looks for next to itself', async () => {
    const { outputs } = (await releaseBuild('mainOptions')).metafile;
    assert.deepStrictEqual(
      Object.values(outputs).flatMap((output) =>
        Object.keys(output.inputs).filter((input) =>
          /^node_modules\/(?:koffi|@koromix)\//.test(input),
        ),
      ),
      [],
    );
    assert.ok(
      outputs['dist/main.js'].imports.some(
        (imported) => imported.path === 'koffi' && imported.external,
      ),
    );
    const { build } = JSON.parse(
      fs.readFileSync(path.join(appFolder, 'package.json'), 'utf8'),
    );
    assert.deepStrictEqual(build.asarUnpack, [
      'node_modules/node-pty/**',
      'node_modules/koffi/**',
      'node_modules/@koromix/**',
    ]);
  });

  test('packs every file koffi loads, leaving out only its sources, as an installed build could not load it otherwise, and the commander listed no folder', async () => {
    const modules = path.join(appFolder, 'node_modules');
    const required: string[] = JSON.parse(
      execFileSync(
        process.execPath,
        [
          '-e',
          "require('koffi'); process.stdout.write(JSON.stringify(Object.keys(require.cache)))",
        ],
        { cwd: appFolder, encoding: 'utf8' },
      ),
    );
    const loaded = required.filter((file) =>
      file.startsWith(modules + path.sep),
    );
    const folders = new Set(
      loaded.map((file) => {
        const [scope, name] = path.relative(modules, file).split(path.sep);
        return path.join(modules, scope, scope.startsWith('@') ? name : '');
      }),
    );
    assert.deepStrictEqual(
      [...folders].map((folder) => path.relative(modules, folder)).toSorted(),
      [
        'koffi',
        path.join('@koromix', `koffi-${process.platform}-${process.arch}`),
      ].toSorted(),
    );
    const packed = new Set(
      (await Promise.all([...folders].map(packedFilesOf))).flat(),
    );
    assert.deepStrictEqual(
      loaded.filter((file) => !packed.has(file)),
      [],
    );
    assert.ok(
      ![...packed].some((file) => /\.(?:cc|hh|inc|def|S|asm)$/.test(file)),
    );
  });
});
