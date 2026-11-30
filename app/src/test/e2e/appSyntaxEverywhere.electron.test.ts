import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ElectronApplication, Page } from 'playwright-core';
import { afterAll, beforeAll, suite, test } from 'vitest';
import { closeOrKill, launchApp } from './appLaunch';
import { waitFor } from '../helpers/fixtures';
import { tempRepository } from '../helpers/repositories';
import { removeFolder, tempFolder } from '../helpers/tempFolders';
import { commitRow } from './commitRows';
import { strings } from '../../lib/shared/strings';

const code = (value: number) =>
  `export function twice(value: number) {\n  return value * ${value};\n}\n`;

const keywordsShown = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    [...document.querySelectorAll('.cell-rows')].flatMap((host) =>
      host instanceof HTMLElement && host.getClientRects().length > 0
        ? (host.seenRows?.() ?? []).flatMap(({ pieces }) =>
            pieces
              .filter(({ kind }) => kind === 'keyword')
              .map(({ text }) => text),
          )
        : [],
    ),
  );

const rowsShown = (page: Page): Promise<string> =>
  page.evaluate(() =>
    JSON.stringify(
      [...document.querySelectorAll('.cell-rows')]
        .filter(
          (host) => host instanceof HTMLElement && host.getClientRects().length,
        )
        .map((host) =>
          (host instanceof HTMLElement ? (host.seenRows?.() ?? []) : [])
            .slice(0, 4)
            .map(({ text, pieces }) => [
              text,
              pieces.map(({ kind }) => kind).join(','),
            ]),
        ),
    ),
  );

suite('App syntax everywhere', () => {
  let folder: string;
  let app: ElectronApplication;
  let page: Page;

  const colored = (where: string) =>
    waitFor(
      async () => (await keywordsShown(page)).includes('function'),
      `the keywords of the ${where} colored`,
    ).catch(async (error: unknown) => {
      throw new Error(`${String(error)}: ${await rowsShown(page)}`);
    });

  const show = (tab: number) =>
    page.locator('.tabs [role="tab"]').nth(tab).click();

  beforeAll(async () => {
    folder = tempFolder('app-syntax-everywhere');
    const repository = await tempRepository(path.join(folder, 'repo'));
    await repository.commit('first', { 'code.ts': code(1) });
    await repository.commit('second', { 'code.ts': code(2) });
    const files = path.join(folder, 'files');
    fs.mkdirSync(files);
    const viewed = path.join(files, 'viewed.ts');
    const edited = path.join(files, 'edited.ts');
    const older = path.join(files, 'older.ts');
    const newer = path.join(files, 'newer.ts');
    const notes = path.join(files, 'notes.md');
    fs.writeFileSync(viewed, code(1));
    fs.writeFileSync(edited, code(1));
    fs.writeFileSync(older, code(1));
    fs.writeFileSync(newer, code(2));
    fs.writeFileSync(notes, `# Notes\n\n\`\`\`ts\n${code(1)}\`\`\`\n`);
    const profile = path.join(folder, 'profile');
    fs.mkdirSync(profile, { recursive: true });
    fs.writeFileSync(
      path.join(profile, 'state.json'),
      JSON.stringify({
        tabs: [
          { id: '1', tool: 'viewer', root: viewed },
          { id: '2', tool: 'editor', root: edited },
          { id: '3', tool: 'viewer', root: notes },
          { id: '4', tool: 'diff', compare: { old: older, new: newer } },
          { id: '5', tool: 'git', root: repository.root },
        ],
        activeTab: '1',
      }),
    );
    app = await launchApp(profile);
    page = await app.firstWindow();
  });

  afterAll(async () => {
    if (app !== undefined) {
      await closeOrKill(app);
    }
    removeFolder(folder);
  });

  test('colors the code of a file viewed, edited, previewed in Markdown, compared with another file, inline and side by side, and changed by a commit, inline and side by side, as the diff of two files went uncolored once its header rows were left out and no test looked at its colors', async () => {
    await colored('file viewed');
    await show(1);
    await colored('file edited');
    await show(2);
    await page.locator('.viewer .markdown').waitFor();
    await colored('code block of a Markdown preview');
    await show(3);
    const layouts = (button: string) =>
      page.locator(`.column-title button[data-tip="${button}"]:visible`);
    await colored('two files compared side by side');
    await layouts(strings.diff.inline).click();
    await colored('two files compared inline');
    await layouts(strings.diff.sideBySide).click();
    await show(4);
    await commitRow(page, 'second').click();
    await colored('commit side by side');
    await layouts(strings.diff.inline).click();
    await colored('commit inline');
    await layouts(strings.diff.sideBySide).click();
  });
});
