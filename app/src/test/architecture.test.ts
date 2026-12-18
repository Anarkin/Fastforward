import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { backgroundTools, toolOrder, tools } from '../shell/shared/tools';
import { isRecord, ownPropertyOf } from '../lib/shared/objects';
import { shortcutEntries } from '../shell/page/toolShortcuts';
import { defaultSettings } from './helpers/fixtures';
import { programsOfSuffixes } from './helpers/programs';
import { componentStates } from './helpers/componentStates';
import {
  broadStoreReads,
  createStoreCalls,
  exportsOtherThanComponents,
  seededFromStore,
  statesIn,
} from './helpers/stateScan';
import {
  source,
  appFolder,
  testFiles,
  mirrored,
  sourceFiles,
  importsOf,
  read,
  components,
  sourceAndHelperFiles,
  filesAmong,
} from './helpers/sourceGraph';

function doorsOf(tool: string): boolean[] {
  return [
    sourceFiles.includes(`tools/${tool}/main/tool.ts`) &&
      sourceFiles
        .filter((file) => file.startsWith('boot/'))
        .some((file) => importsOf(file).includes(`tools/${tool}/main/tool`)),
    sourceFiles.includes(`tools/${tool}/page/tool.tsx`) &&
      importsOf('shell/page/tools.tsx').includes(`tools/${tool}/page/tool`),
  ];
}

function countedOver(
  files: readonly string[],
  count: (file: string) => number,
): Record<string, number> {
  return Object.fromEntries(
    files
      .map((file) => [file, count(file)] as const)
      .filter(([, counted]) => counted > 0),
  );
}

function partialsOf(folder: string): string[] {
  return [
    ...read(`${folder}/style.css`).matchAll(/^@import '\.\/([^']+)';$/gm),
  ].map(([, partial]) => `${folder}/${partial}`);
}

const storeHookNames = [
  'Shell',
  ...tools.map((tool) => `${tool.charAt(0).toUpperCase()}${tool.slice(1)}`),
];

suite('Architecture', () => {
  test('holds in a component, by useState or useReducer, only a state helpers/componentStates.ts lists, a state a tab shown again may lose, as everything that outlives the component lives in the store, so a state added later is weighed before it lands', () => {
    const held = sourceFiles
      .filter((file) =>
        /^(?:lib|shell|tools\/[^/]+|components\/[^/]+)\/page\/.+\.tsx?$/.test(
          file,
        ),
      )
      .flatMap((file) => statesIn(read(file)).map((name) => `${file} ${name}`));
    assert.deepStrictEqual(
      held.toSorted(),
      Object.keys(componentStates).toSorted(),
    );
  });

  test('says of each state a component holds which kind it is, a measure, a moment, a trigger or made once, and why a tab shown again may lose it', () => {
    assert.deepStrictEqual(
      Object.entries(componentStates).filter(
        ([, why]) =>
          !/^(?:a measure|a moment|a trigger|made once): \S/.test(why),
      ),
      [],
    );
  });

  test('seeds no state a component holds from a store, as what outlives the component lives in the store and is read there, a restore reading it through the restore hook', () => {
    assert.deepStrictEqual(
      [
        'const kept = useGit((state) => state.kept); const [shown, setShown] = useState(kept);',
        'const [query, setQuery] = useState(() => useViewer.getState().query);',
        'const { keptQuery } = useEditorActions(); const [text] = useState(keptQuery());',
        'const [open, setOpen] = useState(false);',
        'const kept = useGit((state) => state.kept); const [other] = useState({ kept: 1 });',
      ].map(seededFromStore),
      [['[shown, setShown]'], ['[query, setQuery]'], ['[text]'], [], []],
    );
    assert.deepStrictEqual(
      sourceFiles
        .filter((file) =>
          /^(?:lib|shell|tools\/[^/]+|components\/[^/]+)\/page\/.+\.tsx?$/.test(
            file,
          ),
        )
        .flatMap((file) =>
          seededFromStore(read(file)).map((name) => `${file} ${name}`),
        ),
      [],
    );
  });

  test('keeps each source file in the folder of its part, the library, the shell, a tool or a component, by where it runs, or in boot', () => {
    const placed =
      /^(?:(?:lib|shell|tools\/[^/]+|components\/[^/]+)\/(?:main|page|shared)\/.+|boot\/[^/]+)$/;
    assert.deepStrictEqual(
      sourceFiles.filter((file) => !placed.test(file)),
      [],
    );
  });

  test('gives each tab tool two doors, main/tool.ts, which boot builds, and page/tool.tsx, which the registry of the page shows, and each background tool main/tool.ts alone', () => {
    assert.deepStrictEqual(
      Object.fromEntries(tools.map((tool) => [tool, doorsOf(tool)])),
      Object.fromEntries(tools.map((tool) => [tool, [true, true]])),
    );
    assert.deepStrictEqual(
      Object.fromEntries(backgroundTools.map((tool) => [tool, doorsOf(tool)])),
      Object.fromEntries(backgroundTools.map((tool) => [tool, [true, false]])),
    );
  });

  test('gives each tool a folder of its own, and no folder to anything else', () => {
    const tabToolNames = new Set<string>(tools);
    assert.deepStrictEqual(
      backgroundTools.filter((tool) => tabToolNames.has(tool)),
      [],
    );
    assert.deepStrictEqual(
      fs.readdirSync(path.join(source, 'tools')).toSorted(),
      [...tools, ...backgroundTools].toSorted(),
    );
  });

  test('gives the library, the shell and each tab tool a main, a page and a shared folder, and nothing else', () => {
    const parts = ['lib', 'shell', ...tools.map((tool) => `tools/${tool}`)];
    assert.deepStrictEqual(
      Object.fromEntries(
        parts.map((part) => [
          part,
          fs.readdirSync(path.join(source, part)).toSorted(),
        ]),
      ),
      Object.fromEntries(
        parts.map((part) => [part, ['main', 'page', 'shared']]),
      ),
    );
  });

  test('gives each background tool a main folder, and a page or a shared one only where it runs there, and nothing else', () => {
    assert.deepStrictEqual(
      backgroundTools.flatMap((tool) =>
        fs
          .readdirSync(path.join(source, 'tools', tool))
          .filter((folder) => !['main', 'page', 'shared'].includes(folder))
          .map((folder) => `tools/${tool}/${folder}`)
          .concat(
            fs.existsSync(path.join(source, 'tools', tool, 'main'))
              ? []
              : [`tools/${tool} has no main`],
          ),
      ),
      [],
    );
  });

  test('gives each component a page folder, and a main or a shared one only where it runs there, and nothing else', () => {
    assert.deepStrictEqual(
      components.flatMap((component) =>
        fs
          .readdirSync(path.join(source, 'components', component))
          .filter((folder) => !['main', 'page', 'shared'].includes(folder))
          .map((folder) => `components/${component}/${folder}`)
          .concat(
            fs.existsSync(path.join(source, 'components', component, 'page'))
              ? []
              : [`components/${component} has no page`],
          ),
      ),
      [],
    );
  });

  test('names no file of the shell, a tool or a component after the part, as its folder names it already, but the files that run the git program', () => {
    const gitProgram = new Set([
      'gitCommand',
      'gitDir',
      'gitDirPaths',
      'gitLocator',
      'gitOutput',
      'gitProcesses',
      'gitSpawner',
      'gitSpawnerWorker',
    ]);
    assert.deepStrictEqual(
      sourceFiles.filter((file) => {
        const parts = file.split('/');
        const [kind] = parts;
        const owner =
          kind === 'shell'
            ? 'shell'
            : kind === 'tools' || kind === 'components'
              ? parts[1]
              : undefined;
        const stem = (parts.at(-1) ?? '').replace(/\..*$/, '');
        return (
          owner !== undefined &&
          stem.startsWith(owner) &&
          /^[A-Z]/.test(stem.slice(owner.length)) &&
          !gitProgram.has(stem)
        );
      }),
      [],
    );
  });

  test('names no file kept, as what a tab keeps is its view, held by its store', () => {
    assert.deepStrictEqual(
      fs
        .readdirSync(source, { recursive: true, encoding: 'utf8' })
        .filter((file) => /^kept|Kept/.test(path.basename(file))),
      [],
    );
  });

  test('gives each tool the files every tool has, by the same names: main/tool.ts, page/tool.tsx, page/store.ts, page/keymap.ts and shared/protocol.ts, and page/state.ts and page/tabView.ts but the terminal, whose screens the main process keeps', () => {
    const skeleton = [
      'main/tool.ts',
      'page/tool.tsx',
      'page/store.ts',
      'page/keymap.ts',
      'shared/protocol.ts',
    ];
    const ofTabs = ['page/state.ts', 'page/tabView.ts'];
    assert.deepStrictEqual(
      tools.flatMap((tool) =>
        [...skeleton, ...(tool === 'terminal' ? [] : ofTabs)]
          .filter(
            (file) => !fs.existsSync(path.join(source, 'tools', tool, file)),
          )
          .map((file) => `tools/${tool}/${file}`),
      ),
      [],
    );
  });

  test('keeps the stores out of the library, which holds no state, and out of the components, which make no store but read the one their host hands them', () => {
    assert.deepStrictEqual(
      sourceFiles
        .filter((file) => file.startsWith('lib/'))
        .filter(
          (file) =>
            /from 'zustand[/']/.test(read(file)) ||
            importsOf(file).some((target) => target.endsWith('/store')),
        ),
      [],
    );
    assert.deepStrictEqual(
      sourceFiles
        .filter((file) => file.startsWith('components/'))
        .filter(
          (file) =>
            /\bcreateStore\b|from ['"]zustand\/|import\s+(?:\{[^}]*\bcreate\b[^}]*\}|\*\s+as\s+\w+|create\b)[^;]*from\s+['"]zustand['"]|\bcreateContext\b/.test(
              read(file),
            ) || importsOf(file).some((target) => target.endsWith('/store')),
        ),
      [],
    );
  });

  test('makes a context only to hand out the store of the shell or of a tool, so the library makes none, as it holds no state, but the two through which the shell hands its library the looks of paths, read from its store, so every path is drawn alike, and the menu of a part of a path and the following of one, so every part opens the same menu and every link the tool its path asks for', () => {
    assert.deepStrictEqual(
      sourceFiles
        .filter((file) => read(file).includes('createContext'))
        .toSorted(),
      [
        'lib/page/pathLooks.ts',
        'lib/page/pathMenu.ts',
        'shell/page/store.ts',
        'tools/canvas/page/store.ts',
        'tools/commander/page/store.ts',
        'tools/diff/page/store.ts',
        'tools/editor/page/store.ts',
        'tools/git/page/store.ts',
        'tools/http/page/store.ts',
        'tools/paint/page/store.ts',
        'tools/settings/page/store.ts',
        'tools/viewer/page/store.ts',
      ],
    );
  });

  test("keeps the styles of the shell, of each tool and of each component in a sheet of their own, each tool's loaded by its page after the shell's and each component's by its own code, a long sheet split into partial sheets beside it that it alone imports, in the order of its rules", () => {
    const sheets = [
      'shell/page',
      ...tools.map((tool) => `tools/${tool}/page`),
      ...backgroundTools
        .map((tool) => `tools/${tool}/page`)
        .filter((folder) => sourceFiles.includes(`${folder}/style.css`)),
      ...components
        .map((component) => `components/${component}/page`)
        .filter((folder) => sourceFiles.includes(`${folder}/style.css`)),
    ];
    assert.deepStrictEqual(
      sourceFiles.filter((file) => file.endsWith('.css')).toSorted(),
      sheets
        .flatMap((folder) => [`${folder}/style.css`, ...partialsOf(folder)])
        .toSorted(),
    );
    assert.deepStrictEqual(
      sheets
        .filter((folder) => partialsOf(folder).length > 0)
        .flatMap((folder) =>
          read(`${folder}/style.css`)
            .split('\n')
            .filter(
              (line) => line.trim() !== '' && !line.startsWith('@import '),
            ),
        ),
      [],
    );
    assert.deepStrictEqual(
      sourceFiles.filter(
        (file) =>
          /\.tsx?$/.test(file) &&
          [...read(file).matchAll(/^import '(\.[^']+\.css)';$/gm)].some(
            ([, sheet]) => sheet !== './style.css',
          ),
      ),
      [],
    );
    assert.ok(read('shell/page/main.tsx').startsWith("import './style.css';"));
    assert.deepStrictEqual(
      tools.filter(
        (tool) =>
          !read(`tools/${tool}/page/tool.tsx`).includes(
            "import './style.css';",
          ),
      ),
      [],
    );
    assert.deepStrictEqual(
      backgroundTools.filter(
        (tool) =>
          sourceFiles.includes(`tools/${tool}/page/style.css`) &&
          !sourceFiles.some(
            (file) =>
              file.startsWith(`tools/${tool}/page/`) &&
              /\.tsx?$/.test(file) &&
              read(file).includes("import './style.css';"),
          ),
      ),
      [],
    );
    assert.deepStrictEqual(
      components.filter(
        (component) =>
          sourceFiles.includes(`components/${component}/page/style.css`) &&
          !sourceFiles.some(
            (file) =>
              file.startsWith(`components/${component}/page/`) &&
              /\.tsx?$/.test(file) &&
              read(file).includes("import './style.css';"),
          ),
      ),
      [],
    );
  });

  test('keeps the tests of <path> of the app in test/<path>, of src and of scripts, and the tests of the build, of the app end to end and of its performance, and the helpers they share, each in a folder of their own, build, e2e, perf and helpers', () => {
    const grouped = ['build', 'e2e', 'perf', 'helpers'];
    assert.deepStrictEqual(
      testFiles.filter((file) => {
        const folder = path.posix.dirname(file);
        const [top] = folder.split('/');
        return folder === '.'
          ? ![
              'architecture.test.ts',
              'boundaries.test.ts',
              'capabilities.test.ts',
              'components.test.ts',
              'docs.test.ts',
              'lessons.test.ts',
              'naming.test.ts',
              'searching.test.ts',
              'shortcutsShown.test.ts',
              'unification.test.ts',
              'setup.ts',
              'unitSetup.ts',
            ].includes(file)
          : grouped.includes(top)
            ? folder !== top
            : !['src', 'scripts'].includes(top) || !mirrored(folder, appFolder);
      }),
      [],
    );
  });

  test('names each test file <name>.test.ts, or <name>.<suffix>.test.ts by a suffix the setup knows the real program of, so a misspelt suffix lands in no project unnoticed', () => {
    const named = new RegExp(
      `^[^.]+(?:\\.(?:${Object.keys(programsOfSuffixes).join('|')}))?\\.test\\.tsx?$`,
    );
    assert.deepStrictEqual(
      testFiles.filter(
        (file) =>
          /\.test\.tsx?$/.test(file) && !named.test(path.posix.basename(file)),
      ),
      [],
    );
  });

  test('gives each suffix of the tests a project of its own in vitest.config.mts, and names each in docs/WORKFLOW.md', () => {
    const suffixes = Object.keys(programsOfSuffixes).toSorted();
    const config = fs.readFileSync(
      path.join(appFolder, 'vitest.config.mts'),
      'utf8',
    );
    const operations = fs.readFileSync(
      path.join(appFolder, '..', 'docs', 'WORKFLOW.md'),
      'utf8',
    );
    assert.deepStrictEqual(
      [
        ...new Set(
          [...config.matchAll(/\*\.([^.'/]+)\.test\.\{ts,tsx\}'/g)].map(
            ([, suffix]) => suffix,
          ),
        ),
      ].toSorted(),
      suffixes,
    );
    assert.deepStrictEqual(
      suffixes.filter((suffix) => !operations.includes(`\`.${suffix}\``)),
      [],
    );
  });

  test('writes a .tsx only for what renders, each holding JSX', () => {
    assert.deepStrictEqual(
      sourceAndHelperFiles.filter(
        (file) =>
          file.endsWith('.tsx') && !/<\/[A-Za-z]|\/>|<>/.test(read(file)),
      ),
      [],
    );
  });

  test('exports from a .tsx only its components and the types of their props, keeping functions, constants, hooks and other classes in a .ts, where they are tested without React, and a helper only its component uses beside it unexported, so what builds elements is a component and what decides is data', () => {
    assert.deepStrictEqual(
      [
        'export function Box() {}',
        'export const helper = 1;',
        'export { foo, type Bar };',
        'export * from "./x";',
        'export type * from "./x";',
        'export default function Box() {}',
        'export default helper;',
      ].map(exportsOtherThanComponents),
      [0, 1, 1, 1, 0, 0, 1],
    );
    assert.deepStrictEqual(
      countedOver(
        sourceAndHelperFiles.filter((file) => file.endsWith('.tsx')),
        (file) => exportsOtherThanComponents(read(file)),
      ),
      {},
    );
  });

  test('lets a .ts import nothing from a .tsx, its types included, so the logic of the page never depends on a component', () => {
    assert.deepStrictEqual(
      countedOver(
        sourceAndHelperFiles.filter((file) => file.endsWith('.ts')),
        (file) =>
          importsOf(file)
            .flatMap((target) => filesAmong(sourceAndHelperFiles, target))
            .filter((target) => target.endsWith('.tsx')).length,
      ),
      {},
    );
  });

  test('makes the stores of the page with zustand only in the store.ts of the page of the shell and of each tool, one in each, so contexts never stack', () => {
    assert.deepStrictEqual(
      [
        'createStore(fn)',
        'createStore<A<B>>(fn)',
        'createStore<{ run: () => void }>()(fn)',
        'type S = typeof createStore;',
      ].map(createStoreCalls),
      [1, 1, 1, 0],
    );
    assert.deepStrictEqual(
      sourceFiles
        .map((file) => ({
          file,
          stores: createStoreCalls(read(file)),
        }))
        .filter(({ stores }) => stores > 0)
        .filter(
          ({ file, stores }) =>
            stores > 1 ||
            !/^(?:shell|tools\/[^/]+)\/page\/store\.ts$/.test(file),
        ),
      [],
    );
  });

  test('keeps every posting action of a tab tool in its store rather than calling post directly from its components', () => {
    assert.deepStrictEqual(
      tools.flatMap((tool) =>
        sourceFiles
          .filter(
            (file) =>
              file.startsWith(`tools/${tool}/page/`) && file.endsWith('.tsx'),
          )
          .filter((file) => /\bpost\s*\(/.test(read(file))),
      ),
      [],
    );
  });

  test('subscribes to stores through a selector returning a narrow value rather than the whole store or a fresh literal object or array', () => {
    const broad = [
      'useGit()',
      'useGit((state) => state)',
      'useGit(($s) => $s)',
      'useGit((state) => { return state; })',
      'useStore(store)',
      'useStore(useGitStore())',
      'useStore(\n  useGitStore(),\n)',
      'useStore(props.store)',
      'useStore<State>(store)',
      'useStore(store, (s) => s)',
      'useOverlayState(store)',
      'useOverlayState(store, (s) => ({ a: s.phase }))',
      'useViewer((state) => ({ a: state.tab }))',
      'useViewer((s) => { return { a: s.tab }; })',
      'useDiff((s) => { return [s.tab]; })',
      'useGit<Foo>((s) => ({ a: s.tab }))',
      'useSettings(({ listed }) => ({ listed }))',
      'useDiff((state) => [state.tab])',
    ];
    const narrow = [
      'useGit((state) => state.tab)',
      'useViewerActions()',
      'useStore(store, (state) => state.tab)',
      'useOverlayState(store, (state) => state.phase)',
      'useGit((s) => s.items.some((x) => [1, 2].includes(x)))',
    ];
    assert.deepStrictEqual(
      broad.filter(
        (sample) => broadStoreReads(sample, storeHookNames).length === 0,
      ),
      [],
    );
    assert.deepStrictEqual(
      narrow.flatMap((sample) => broadStoreReads(sample, storeHookNames)),
      [],
    );
    assert.deepStrictEqual(
      sourceFiles
        .filter((file) =>
          /^(?:lib|shell|tools\/[^/]+|components\/[^/]+)\/page\/.+\.tsx?$/.test(
            file,
          ),
        )
        .flatMap((file) =>
          broadStoreReads(read(file), storeHookNames).map(
            (found) => `${file}: ${found}`,
          ),
        ),
      [],
    );
  });

  test('keeps every sheet of styles within 800 lines, as the linter holds the code to and reads no styles', () => {
    assert.deepStrictEqual(
      sourceFiles.filter(
        (file) =>
          file.endsWith('.css') &&
          read(file).trimEnd().split('\n').length > 800,
      ),
      [],
    );
  });

  test('keeps the settings of each tool, the color of its icon in both themes among them, under tools, by its id, in the order of the tools of the app, the background tools first, as the shortcuts list them', () => {
    const raw: unknown = JSON.parse(read('shell/main/settings.json'));
    const rawTools = ownPropertyOf(raw, 'tools');
    assert.ok(isRecord(rawTools));
    assert.deepStrictEqual(Object.keys(rawTools), toolOrder);
    const settings = defaultSettings();
    assert.deepStrictEqual(Object.keys(settings.tools), toolOrder);
    assert.deepStrictEqual(toolOrder, [...backgroundTools, ...tools]);
    for (const theme of ['light', 'dark'] as const) {
      assert.deepStrictEqual(
        toolOrder.filter(
          (tool) => !Object.hasOwn(settings.tools[tool].colors[theme], 'icon'),
        ),
        [],
        theme,
      );
      assert.deepStrictEqual(
        Object.keys(settings.colors[theme]).filter((name) =>
          name.endsWith('icon'),
        ),
        [],
        theme,
      );
    }
    assert.deepStrictEqual(
      shortcutEntries.map((entry) => entry.id),
      ['everywhere', ...toolOrder],
    );
    assert.deepStrictEqual(
      toolOrder.filter((tool) => Object.hasOwn(settings, tool)),
      [],
    );
  });

  test('draws every path and every name of a file or folder through the path component, each part as the commander lists it, so a sentence names none as a plain name and only the name module draws one', () => {
    const code = sourceFiles.filter((file) => /\.tsx?$/.test(file));
    assert.deepStrictEqual(
      [
        ...read('lib/shared/strings.ts').matchAll(
          /\bnamed\((\w*(?:file|folder|path|target|archive|root|item|repository|copy|old|changed)\w*)\)/gi,
        ),
      ].map(([found]) => found),
      [],
    );
    assert.deepStrictEqual(
      code.filter((file) => /<Name\b/.test(read(file))),
      ['lib/page/name.tsx'],
    );
    assert.deepStrictEqual(
      code.filter((file) => /\bpath-part\b/.test(read(file))),
      ['lib/page/pathLooks.ts'],
    );
  });

  test('marks what a filter found only through HighlightWords and what a find found only through the marks of the finds, in the colors of the search, so every match looks alike', () => {
    const code = sourceFiles.filter((file) => /\.tsx?$/.test(file));
    assert.deepStrictEqual(
      code.filter((file) => /<mark\b/.test(read(file))),
      ['lib/page/highlight.tsx'],
    );
    assert.deepStrictEqual(
      code.filter((file) => /\bfind-match\b/.test(read(file))),
      ['components/cells/page/cellLook.ts'],
    );
    assert.deepStrictEqual(
      sourceFiles.filter(
        (file) => file.endsWith('.css') && /\bsearch-match\b/.test(read(file)),
      ),
      [
        'shell/page/scrollbarMarks.css',
        'shell/page/text.css',
        'tools/viewer/page/pdf.css',
      ],
    );
  });

  test('draws every scrollbar by the rules of the stylesheet of the window alone, so no tool gives its own another look: no other stylesheet names a part of a scrollbar, but for the text edited taking away the one below it, which a stand-in draws; and lists the stylesheets that make something scroll, so what scrolls anew is given the scrollbar of the app on purpose, held to it by the tests of every scrollbar alike', () => {
    const styles = sourceFiles.filter((file) => file.endsWith('.css'));
    assert.deepStrictEqual(
      styles.filter((file) => read(file).includes('::-webkit-scrollbar')),
      ['shell/page/window.css', 'components/editing/page/style.css'],
    );
    assert.deepStrictEqual(
      read('components/editing/page/style.css')
        .split('}')
        .filter((rule) => rule.includes('::-webkit-scrollbar'))
        .map((rule) => rule.replace(/\s+/g, ' ').trim()),
      [
        '.editor-surface .editor-scroller::-webkit-scrollbar:horizontal { height: 0;',
      ],
    );
    assert.deepStrictEqual(
      styles.filter((file) =>
        /overflow[a-z-]*:[^;]*\b(?:auto|scroll)\b/.test(read(file)),
      ),
      [
        'shell/page/columns.css',
        'shell/page/menus.css',
        'shell/page/notices.css',
        'shell/page/rows.css',
        'shell/page/shortcuts.css',
        'shell/page/text.css',
        'components/viewer/page/style.css',
        'tools/git/page/clone.css',
        'tools/git/page/commit.css',
        'tools/git/page/messagePeek.css',
        'tools/git/page/refPopups.css',
        'tools/http/page/style.css',
        'tools/paint/page/style.css',
        'tools/settings/page/style.css',
        'tools/viewer/page/markdown.css',
        'tools/viewer/page/pdf.css',
      ],
    );
  });

  test('draws every box people search in with the SearchBar, so every search looks and works alike: the classes of the boxes before it are gone, and no other page code draws an input but the dialogs that ask for a text, the replace box of the editor and the fields of the HTTP and Settings tools', () => {
    const before =
      /\b(?:find-field|search-field|search-input|locations-search|menu-filter|commander-filter-input)\b/;
    assert.deepStrictEqual(
      sourceFiles.filter(
        (file) => /\.(?:tsx?|css)$/.test(file) && before.test(read(file)),
      ),
      [],
    );
    assert.deepStrictEqual(
      sourceFiles.filter(
        (file) => file.endsWith('.tsx') && /<input\b/.test(read(file)),
      ),
      [
        'lib/page/promptPopup.tsx',
        'lib/page/searchBar.tsx',
        'components/editing/page/findBar.tsx',
        'tools/commander/page/changeDatesControls.tsx',
        'tools/commander/page/changeImagesControls.tsx',
        'tools/commander/page/changeRenameControls.tsx',
        'tools/commander/page/packPopup.tsx',
        'tools/commander/page/searchPopup.tsx',
        'tools/commander/page/transferPopup.tsx',
        'tools/git/page/addWorktreePopup.tsx',
        'tools/git/page/clonePopup.tsx',
        'tools/git/page/commitPopup.tsx',
        'tools/git/page/createBranchPopup.tsx',
        'tools/git/page/createTagPopup.tsx',
        'tools/git/page/stashBranchPopup.tsx',
        'tools/git/page/stashPopup.tsx',
        'tools/http/page/authPanel.tsx',
        'tools/http/page/keyValueTable.tsx',
        'tools/http/page/multipartTable.tsx',
        'tools/http/page/requestBar.tsx',
        'tools/settings/page/editors.tsx',
      ],
    );
    const editorFindBar = read('components/editing/page/findBar.tsx');
    assert.strictEqual(editorFindBar.match(/<input\b/g)?.length, 1);
    assert.match(editorFindBar, /<input\s+className="editor-replace-input\b/);
  });

  test('hands the options of a search, its case, whole words and regular expression, on whole as one SearchOptions, naming them one by one only where it is defined and checked, in the SearchBar that toggles them, in the matchers and the finds that match by them, and where the PDF hands them to PDF.js', () => {
    assert.deepStrictEqual(
      sourceFiles.filter(
        (file) =>
          /\.tsx?$/.test(file) &&
          file !== 'lib/shared/strings.ts' &&
          /\b(?:caseSensitive|wholeWord|regex)\b/.test(read(file)),
      ),
      [
        'lib/main/patternSearch.ts',
        'lib/page/searchBar.tsx',
        'lib/shared/filter.ts',
        'lib/shared/searchOptions.ts',
        'lib/shared/textMatches.ts',
        'components/editing/page/find.ts',
        'components/encodings/main/textFind.ts',
        'tools/viewer/page/pdfDocument.ts',
      ],
    );
  });

  test('leaves telling keys, modifiers and buttons apart to itself, so the shortcuts screen lists every one', () => {
    const own = new Set(['lib/shared/keymap.ts', 'lib/shared/strings.ts']);
    const reads =
      /\b(?:e|ev|\w*[eE]vent|input)\.(?:key|code|button|control|meta|alt|shift)\b|\b\w+\.buttons\b|\b(?:ctrlKey|metaKey|altKey|shiftKey|isComposing|keyCode)\b|'(?:Arrow(?:Up|Down|Left|Right)|Page(?:Up|Down)|Home|End|Enter|Escape|Tab|F\d{1,2})'/;
    const offenders = sourceFiles
      .filter((file) => /\.tsx?$/.test(file) && !own.has(file))
      .flatMap((file) =>
        read(file)
          .split('\n')
          .flatMap((line, index) =>
            reads.test(line) ? [`${file}:${index + 1}: ${line.trim()}`] : [],
          ),
      );
    assert.deepStrictEqual(offenders, []);
  });
});
