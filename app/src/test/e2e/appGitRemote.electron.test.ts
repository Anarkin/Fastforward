import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ElectronApplication, Page } from 'playwright-core';
import { afterAll, beforeAll, suite, test } from 'vitest';
import { strings } from '../../lib/shared/strings';
import { closeOrKill, launchApp, savedTabs } from './appLaunch';
import { waitFor } from '../helpers/fixtures';
import { tempRepository, type TempRepository } from '../helpers/repositories';
import { removeFolder, tempFolder } from '../helpers/tempFolders';
import { commitBubble, commitRow, commitsSeen } from './commitRows';

const head = async (of: TempRepository, ref = 'HEAD') =>
  (await of.git('rev-parse', ref)).trim();

suite('App git against a remote', () => {
  let folder: string;
  let app: ElectronApplication;
  let page: Page;
  let repository: TempRepository;
  let remote: TempRepository;
  let elsewhere: TempRepository;

  const pressAction = async (bubble: string, key: string) => {
    let found:
      { left: number; top: number; width: number; height: number } | undefined;
    await waitFor(async () => {
      found = (await commitsSeen(page))
        .flatMap((row) => row.bubbles)
        .find((each) => each.text === bubble)
        ?.actions.find((action) => action.key === key);
      return found !== undefined;
    }, `the ${key} button of ${bubble}`);
    assert.ok(found);
    await page.mouse.click(
      found.left + found.width / 2,
      found.top + found.height / 2,
    );
  };

  beforeAll(async () => {
    folder = tempFolder('git-remote');
    remote = await tempRepository(path.join(folder, 'remote.git'), {
      bare: true,
    });
    repository = await tempRepository(path.join(folder, 'repo'));
    await repository.commit('first', { 'a.txt': 'a\n' });
    await repository.git('remote', 'add', 'origin', remote.root);
    await repository.git('push', '-q', '-u', 'origin', 'main');
    elsewhere = await repository.copy(path.join(folder, 'elsewhere'));
    const profile = path.join(folder, 'profile');
    fs.mkdirSync(profile, { recursive: true });
    fs.writeFileSync(
      path.join(profile, 'state.json'),
      JSON.stringify(savedTabs([repository.root], repository.root)),
    );
    app = await launchApp(profile);
    page = await app.firstWindow();
    await commitRow(page, 'first').waitFor();
  });

  afterAll(async () => {
    await closeOrKill(app);
    removeFolder(folder);
  });

  test('pushes a commit made here from the Push of its branch, pulls one pushed from elsewhere once fetched, and checks a branch of the remote out as a branch tracking it', async () => {
    await repository.commit('mine', { 'b.txt': 'b\n' });
    await commitRow(page, 'mine').waitFor();
    await pressAction('main', 'push');
    await waitFor(
      async () => (await head(remote, 'main')) === (await head(repository)),
      'the commit to be pushed',
    );

    await elsewhere.git('pull', '-q');
    await elsewhere.commit('theirs', { 'c.txt': 'c\n' });
    await elsewhere.git('push', '-q', 'origin', 'main');
    await elsewhere.git('switch', '-q', '-c', 'feature');
    await elsewhere.commit('featured', { 'd.txt': 'd\n' });
    await elsewhere.git('push', '-q', 'origin', 'feature');

    await page.locator('.pin-pair > .nav-button').first().click();
    await commitBubble(page, 'origin/feature', { kind: 'remote' }).waitFor();
    await pressAction('main', 'pull');
    await waitFor(
      async () => (await head(repository)) === (await head(remote, 'main')),
      'the commit to be pulled',
    );
    await commitRow(page, 'theirs').waitFor();

    await commitBubble(page, 'origin/feature', { kind: 'remote' }).click({
      button: 'right',
    });
    await page
      .locator('.context-menu .menu-item', {
        hasText: strings.commits.checkout,
      })
      .click();
    await waitFor(
      async () =>
        (await repository.git('symbolic-ref', '--short', 'HEAD')).trim() ===
        'feature',
      'the branch of the remote to be checked out',
    );
    assert.strictEqual(
      (
        await repository.git('rev-parse', '--abbrev-ref', 'feature@{upstream}')
      ).trim(),
      'origin/feature',
    );
    await commitBubble(page, 'feature', {
      kind: 'branch',
      checkedOut: true,
    }).waitFor();
  });
});
