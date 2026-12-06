import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { brand } from '../lib/shared/brand';
import { appFolder } from './helpers/sourceGraph';

const root = path.join(appFolder, '..');
const home = 'app/src/lib/shared/brand.ts';
const tests = 'app/src/test/';

const scannedWhole = [
  'app/src',
  'app/scripts',
  'app/build/bin',
  'docs',
  '.github',
  '.githooks',
  '.vscode',
];

const scannedFlat = ['', 'app', 'app/build'];

const scannedAlone = ['.claude/settings.json'];

const skippedFolders: Readonly<Record<string, readonly string[]>> = {
  '': ['.git', '.claude', '.vs', '.idea', 'node_modules'],
  app: [
    'node_modules',
    'dist',
    'release',
    'coverage',
    'perf-results',
    'perf-build',
  ],
  'app/build': ['7zip', 'icons'],
};

const skippedFiles = ['app/test-durations.json', '.git'];

const pictures =
  /\.(?:png|ico|icns|gif|jpe?g|webp|bmp|pdf|zip|7z|wasm|woff2?)$/;

const under = (folder: string, name: string): string =>
  folder === '' ? name : `${folder}/${name}`;

function entriesOf(folder: string): fs.Dirent[] {
  return fs.readdirSync(path.join(root, folder), { withFileTypes: true });
}

function filesUnder(folder: string): string[] {
  return entriesOf(folder).flatMap((entry) =>
    entry.isDirectory()
      ? filesUnder(under(folder, entry.name))
      : entry.isFile()
        ? [under(folder, entry.name)]
        : [],
  );
}

const scanned = [
  ...scannedWhole.flatMap(filesUnder),
  ...scannedFlat.flatMap((folder) =>
    entriesOf(folder)
      .filter((entry) => entry.isFile())
      .map((entry) => under(folder, entry.name)),
  ),
  ...scannedAlone,
]
  .filter((file) => !pictures.test(file) && !skippedFiles.includes(file))
  .toSorted();

const texts = new Map<string, string>();

function textOf(file: string): string {
  let text = texts.get(file);
  if (text === undefined) {
    const whole = path.join(root, file);
    text = fs.existsSync(whole) ? fs.readFileSync(whole, 'utf8') : '';
    texts.set(file, text);
  }
  return text;
}

const escaped = (text: string): string =>
  text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const forms = [
  ...new Set([
    brand.name,
    brand.slug,
    brand.identifier,
    brand.envPrefix.slice(0, -1),
  ]),
];

const namePattern = `[\\w.-]*(?:${forms.map(escaped).join('|')})[\\w.-]*`;
const commandPattern = `(?<![\\w#-])${escaped(brand.command)}(?!\\w)`;

const wordsIn = (text: string, pattern: string): string[] =>
  Array.from(text.matchAll(new RegExp(pattern, 'g')), ([word]) => word);

function hitsOf(file: string, pattern: string): string[] {
  const inPath = wordsIn(file, pattern).map(
    (word) => `${file} is named ${word}`,
  );
  const inText = textOf(file)
    .split('\n')
    .flatMap((line, at) =>
      wordsIn(line, pattern).map((word) => `${file}:${at + 1} ${word}`),
    );
  return [...inPath, ...inText];
}

const variable = (name: string): string => `${brand.envPrefix}${name}`;
const appImage = `${brand.identifier}_appimage`;
const program = `${brand.name}.exe`;
const posixCommand = `app/build/bin/${brand.command}`;
const windowsCommand = `app/build/bin/${brand.command}.cmd`;

const namesAllowed: Readonly<Record<string, readonly string[]>> = {
  '.github/workflows/ci.yml': [variable('TEST_SCALE')],
  '.github/workflows/scales.yml': [variable('TEST_SCALE')],
  '.github/workflows/stress.yml': [variable('TEST_SCALE')],
  [posixCommand]: [appImage, program, appImage, brand.name, brand.slug],
  [windowsCommand]: [
    variable('EXE'),
    program,
    variable('ARGS'),
    variable('CWD'),
    variable('EXE'),
    variable('ARGS'),
    variable('CWD'),
  ],
  'app/package-lock.json': [brand.slug, brand.slug],
  'app/package.json': [
    brand.slug,
    brand.name,
    `${brand.repo}.git`,
    brand.repo,
    brand.id,
    brand.repo,
  ],
  'app/src/shell/page/index.html': [brand.name],
  'docs/README.md': [
    brand.name,
    brand.repo,
    brand.repo,
    brand.name,
    brand.name,
  ],
  'docs/WORKFLOW-PERF.md': [variable('PERF_'), variable('PERF_FILE')],
};

const commandsAllowed: Readonly<Record<string, number>> = {
  [posixCommand]: 1,
  [windowsCommand]: 1,
  'app/package.json': 8,
  'docs/README.md': 2,
};

suite('Naming', () => {
  test('looks through every folder of the repository or leaves it out by name, so a new one is not left unread without anyone deciding so', () => {
    assert.deepStrictEqual(
      scannedFlat.flatMap((folder) =>
        entriesOf(folder)
          .filter((entry) => entry.isDirectory())
          .map((entry) => under(folder, entry.name))
          .filter(
            (found) =>
              !scannedWhole.includes(found) &&
              !scannedFlat.includes(found) &&
              !(skippedFolders[folder] ?? []).includes(
                path.posix.basename(found),
              ),
          ),
      ),
      [],
    );
  });

  test('names the app in brand.ts alone, in every spelling it derives, so another name is a change to that one file and to the few files that cannot read it', () => {
    assert.deepStrictEqual(
      scanned
        .filter((file) => file !== home && !(file in namesAllowed))
        .flatMap((file) => hitsOf(file, namePattern)),
      [],
    );
  });

  test('holds each file that cannot read brand.ts to the names brand.ts gives, word for word, so another name fails here with the list of what to change by hand', () => {
    assert.deepStrictEqual(
      Object.fromEntries(
        Object.keys(namesAllowed).map((file) => [
          file,
          wordsIn(textOf(file), namePattern),
        ]),
      ),
      namesAllowed,
    );
    assert.deepStrictEqual(
      Object.fromEntries(
        Object.keys(commandsAllowed).map((file) => [
          file,
          hitsOf(file, commandPattern).length,
        ]),
      ),
      commandsAllowed,
    );
  });

  test('names the command of the terminal in brand.ts alone, outside the tests, so no sentence, script or doc spells a command the app no longer installs', () => {
    assert.deepStrictEqual(
      scanned
        .filter(
          (file) =>
            file !== home &&
            !file.startsWith(tests) &&
            !(file in commandsAllowed),
        )
        .flatMap((file) => hitsOf(file, commandPattern)),
      [],
    );
  });
});
