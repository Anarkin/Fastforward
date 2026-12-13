import * as assert from 'node:assert';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, sep } from 'node:path';
import { suite, test } from 'vitest';
import { matchingRules, resolved } from '../../../helpers/cascade';
import {
  descendants,
  rendered,
  type MarkupElement,
} from '../../../helpers/markup';
import { stylesheet } from '../../../helpers/pageSources';
import {
  AboutPopupShown,
  ContextMenuShown,
  NoticesShown,
  PathTitleShown,
  ShortcutsPopupShown,
  TabBarShown,
} from '../../../helpers/styleFixtures';
import { DiffViewShown } from '../../../helpers/styleDiffFixtures';
import {
  CommitRowShown,
  FileRowShown,
  MessagePanelShown,
} from '../../../helpers/styleHistoryFixtures';
import { TerminalTool } from '../../../../tools/terminal/page/tool';
import { CellGridProbe } from '../../../../shell/page/cellGridProbe';
import { noop } from './stylesheetFixtures';
import { themeCss } from '../../../../shell/main/theme';
import { defaultSettings } from '../../../helpers/fixtures';

const sources = join(__dirname, '../../../..');

const cssFiles = (folder: string): string[] =>
  readdirSync(folder).flatMap((name) => {
    const at = join(folder, name);
    if (statSync(at).isDirectory()) {
      return name === 'test' ? [] : cssFiles(at);
    }
    return name.endsWith('.css') ? [at] : [];
  });

function codeFiles(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const at = join(folder, name);
    if (statSync(at).isDirectory()) {
      return name === 'test' ? [] : codeFiles(at);
    }
    return /\.tsx?$/.test(name) ? [at] : [];
  });
}

const setByCode = new Set(
  codeFiles(sources).flatMap((file) =>
    [...readFileSync(file, 'utf8').matchAll(/['"`](--[\w-]+)/g)].map(
      ([, name]) => name,
    ),
  ),
);

const themed = new Set(
  [...themeCss(defaultSettings()).matchAll(/(--[\w-]+)\s*:/g)].map(
    ([, name]) => name,
  ),
);

const registered = new Set(
  [...stylesheet().matchAll(/@property\s+(--[\w-]+)/g)].map(([, name]) => name),
);

const inPage = (node: React.ReactNode) =>
  rendered(
    <body>
      <div className="app">
        <div className="tool-area">{node}</div>
      </div>
    </body>,
  );

const shown: Readonly<Record<string, React.ReactNode>> = {
  terminal: <TerminalTool active post={noop} listen={() => noop} />,
  'cell grid probe': <CellGridProbe onGrid={noop} />,
  tabs: <TabBarShown />,
  'context menu': <ContextMenuShown />,
  notices: <NoticesShown />,
  about: <AboutPopupShown />,
  shortcuts: <ShortcutsPopupShown />,
  'path in a row': (
    <div className="path-row">
      <PathTitleShown hidden={[false, false]} />
    </div>
  ),
  'path in the commander': (
    <div className="commander-pane">
      <PathTitleShown hidden={[false, false]} />
    </div>
  ),
  diff: <DiffViewShown />,
  commit: <CommitRowShown />,
  'file of a commit': <FileRowShown />,
  'message peeked': <MessagePanelShown />,
};

const unset = (element: MarkupElement): string[] =>
  matchingRules(element).flatMap(({ declarations, selector }) =>
    [...declarations.values()].flatMap((value) =>
      [...value.matchAll(/var\((--[\w-]+)\)/g)]
        .map(([, name]) => name)
        .filter(
          (name) =>
            !setByCode.has(name) &&
            !themed.has(name) &&
            !registered.has(name) &&
            resolved(element, name) === undefined,
        )
        .map((name) => `${selector}: ${name}`),
    ),
  );

const classNames = /className(?:=|:\s*|\s*=\s*)\{?\s*[`'"]([^`'"]*)[`'"]/g;

const sharedClasses = new Set(
  ['lib', 'shell', 'components']
    .flatMap((folder) => codeFiles(join(sources, folder)))
    .flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(classNames)].flatMap(
        ([, names = '']) =>
          names
            .split(/\s+|\$\{[^}]*\}/)
            .filter((name) => /^[a-z][\w-]*$/.test(name)),
      ),
    ),
);

interface SheetRule {
  readonly file: string;
  readonly selector: string;
  readonly body: string;
}

const sheetRules: readonly SheetRule[] = cssFiles(sources).flatMap((file) =>
  [
    ...readFileSync(file, 'utf8')
      .replaceAll(/\/\*[\s\S]*?\*\//g, '')
      .matchAll(/([^{}@]+)\{([^{}]*)\}/g),
  ].flatMap(([, selectors = '', body = '']) =>
    selectors
      .split(',')
      .map((selector) => selector.trim().replaceAll(/\s+/g, ' '))
      .filter(
        (selector) => selector !== '' && !/^(from|to|\d+%)$/.test(selector),
      )
      .map((selector) => ({ file, selector, body })),
  ),
);

const classesOf = (selector: string) =>
  [...selector.matchAll(/\.([\w-]+)/g)].map(([, name]) => name ?? '');

const ownScope = (selector: string) =>
  classesOf(selector).some((name) => !sharedClasses.has(name));

const declaredUnder = new Map<string, SheetRule[]>();
for (const rule of sheetRules) {
  for (const [, name = ''] of rule.body.matchAll(/(--[\w-]+)\s*:/g)) {
    declaredUnder.set(name, [...(declaredUnder.get(name) ?? []), rule]);
  }
}

const scopedToATool = (name: string) => {
  const declared = declaredUnder.get(name) ?? [];
  return (
    declared.length > 0 &&
    !setByCode.has(name) &&
    !themed.has(name) &&
    !registered.has(name) &&
    declared.every(({ selector }) => ownScope(selector))
  );
};

suite('Style variables', () => {
  test('reads no variable a tool declares on its own elements alone in a rule on the classes every tool shares, unless the rule is scoped to an element of that tool, as the paths of every tool read the spacing of the commander, which only the commander had', () => {
    assert.deepStrictEqual(
      sheetRules
        .filter(({ selector }) => !ownScope(selector))
        .flatMap(({ file, selector, body }) =>
          [...body.matchAll(/var\((--[\w-]+)\)/g)]
            .map(([, name = '']) => name)
            .filter(scopedToATool)
            .map(
              (name) =>
                `${file
                  .slice(sources.length + 1)
                  .split(sep)
                  .join('/')}: ${selector}: ${name}`,
            ),
        ),
      [],
    );
  });

  test('defines every variable a rule reads without a fallback wherever the rule applies, on the element or an element around it, as a variable of the commander alone spaced the paths of every tool and was left out of all but the commander, dropping the spacing silently', () => {
    const missing = Object.entries(shown).flatMap(([what, node]) => [
      ...new Set(
        descendants(inPage(node)).flatMap((element) =>
          unset(element).map((each) => `${what}: ${each}`),
        ),
      ),
    ]);
    assert.deepStrictEqual(missing, []);
  });

  test('registers each CSS @property at most once across the stylesheet so a later rule cannot silently override inheritance or initial values', () => {
    const names = [...stylesheet().matchAll(/@property\s+(--[\w-]+)/g)].map(
      ([, name = '']) => name,
    );
    const duplicates = names.filter(
      (name, index) => names.indexOf(name) !== index,
    );
    assert.deepStrictEqual(duplicates, []);
  });
});
