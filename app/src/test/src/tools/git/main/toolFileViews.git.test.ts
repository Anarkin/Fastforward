import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, suite, test } from 'vitest';
import { tabsKey } from '../../../../../shell/main/storage';
import { workingTreeHash } from '../../../../../tools/git/shared/protocol';
import { noteUntrackedPaths } from '../../../../../tools/git/main/tabContext';
import { plainOf } from '../../../../../lib/shared/sentences';
import { strings } from '../../../../../lib/shared/strings';
import {
  imageUrl,
  maxImageSize,
} from '../../../../../components/diff/shared/imageSources';
import { gitImageRoute } from '../../../../../tools/git/shared/images';
import { soloKey } from '../../../../../tools/git/main/storage';
import {
  tempRepository,
  type TempRepository,
} from '../../../../helpers/repositories';
import {
  recordingLog,
  failOnErrorsLogged,
  takeErrorsLogged,
} from '../../../../helpers/stub';
import { closeViews, withView, gitState } from '../../../../helpers/harness';
import { fortyLines } from '../../../../helpers/gitFixtures';
import { FakeHost } from '../../../../helpers/fakeHost';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

const url = (root: string, file: string, id: string, disk = false) =>
  new URL(imageUrl(gitImageRoute, { root, path: file, id, disk }), 'app://app');

suite('Git tool viewing files', () => {
  let folder: string;
  let other: string;
  let long: TempRepository;

  const { log, error: logged } = recordingLog();
  failOnErrorsLogged(logged);

  beforeAll(async () => {
    folder = tempFolder('file-views');
    const otherRepository = await tempRepository(path.join(folder, 'other'));
    await otherRepository.commit('other');
    other = otherRepository.root;
    long = await tempRepository(path.join(folder, 'long'));
    await long.commit('first', {
      'a.txt': fortyLines(-1),
      'b.txt': fortyLines(-1),
    });
    await long.commit('second', {
      'a.txt': fortyLines(19),
      'b.txt': fortyLines(19),
    });
  });

  afterAll(async () => {
    await closeViews();
    removeFolder(folder);
  });

  test('opens a file of a diff in a viewer tab of its own, from the working tree where it is and from a commit as a copy of its blob, and says why not for a file it can not open', async () => {
    const blob = (await long.git('rev-parse', 'HEAD~1:a.txt')).trim();
    const viewing = async (file: string, fromBlob?: string) => {
      let seen = { viewers: [] as string[], notices: [] as string[] };
      await withView(log, [long.root, other], async (view) => {
        await view.connection.receive({
          type: 'viewFile',
          root: long.root,
          path: file,
          ...(fromBlob === undefined ? {} : { blob: fromBlob }),
        });
        const tabs = view.store.get(tabsKey);
        seen = {
          viewers: Array.isArray(tabs)
            ? tabs.flatMap((tab: unknown) =>
                typeof tab === 'object' &&
                tab !== null &&
                'tool' in tab &&
                tab.tool === 'viewer' &&
                'root' in tab &&
                typeof tab.root === 'string'
                  ? [tab.root]
                  : [],
              )
            : [],
          notices: view.page.messages.flatMap((message) =>
            message.type === 'notice' ? [plainOf(message.message)] : [],
          ),
        };
      });
      return seen;
    };

    assert.deepStrictEqual((await viewing('a.txt')).viewers, [
      path.join(long.root, 'a.txt'),
    ]);
    const copy = path.join(new FakeHost().viewedFiles, blob, 'a.txt');
    assert.deepStrictEqual((await viewing('a.txt', blob)).viewers, [copy]);
    assert.strictEqual(fs.readFileSync(copy, 'utf8'), fortyLines(-1));
    assert.deepStrictEqual(await viewing('../outside.txt'), {
      viewers: [],
      notices: [
        plainOf(
          strings.diff.couldNotView(
            '../outside.txt',
            strings.errors.outsideRepository('../outside.txt'),
          ),
        ),
      ],
    });
    assert.deepStrictEqual(await viewing('gone.txt'), {
      viewers: [],
      notices: [plainOf(strings.diff.viewMissing('gone.txt'))],
    });
  });

  test('opens a file as a commit, the parent of one, HEAD or the index has it in a viewer tab of the file at that version, the commit named whole, read from a copy of the blob there, and says why not for a path the version lacks', async () => {
    const revs = await tempRepository(path.join(folder, 'revs'));
    await revs.commit('one', { 'x.txt': 'one-' });
    const one = (await revs.git('rev-parse', 'HEAD')).trim();
    await revs.commit('two', { 'x.txt': 'two-' });
    const two = (await revs.git('rev-parse', 'HEAD')).trim();
    fs.writeFileSync(path.join(revs.root, 'x.txt'), 'staged-');
    await revs.git('add', 'x.txt');
    fs.writeFileSync(path.join(revs.root, 'x.txt'), 'working-');
    const x = path.join(revs.root, 'x.txt');
    const viewing = async (file: string, rev: string) => {
      let seen = {
        versions: [] as unknown[],
        sizes: [] as unknown[],
        notices: [] as string[],
      };
      await withView(log, [revs.root], async (view) => {
        await view.connection.receive({
          type: 'viewFile',
          root: revs.root,
          path: file,
          rev,
        });
        const tabs = view.store.get(tabsKey);
        seen = {
          versions: Array.isArray(tabs)
            ? tabs.flatMap((tab: unknown) =>
                typeof tab === 'object' &&
                tab !== null &&
                'tool' in tab &&
                tab.tool === 'viewer' &&
                'root' in tab &&
                'version' in tab
                  ? [[tab.root, tab.version]]
                  : [],
              )
            : [],
          sizes: view.page.otherTools.flatMap((sent) =>
            sent.tool === 'viewer' && sent.message.type === 'viewing'
              ? [sent.message.size]
              : [],
          ),
          notices: view.page.messages.flatMap((message) =>
            message.type === 'notice' ? [plainOf(message.message)] : [],
          ),
        };
      });
      return seen;
    };

    assert.deepStrictEqual(
      [
        await viewing('x.txt', `${two}^`),
        await viewing('x.txt', two),
        await viewing('x.txt', 'HEAD'),
        await viewing('x.txt', 'index'),
      ].map((seen) => [seen.versions, seen.sizes]),
      [
        [[[x, { rev: one, file: x }]], [4]],
        [[[x, { rev: two, file: x }]], [4]],
        [[[x, { rev: two, file: x }]], [4]],
        [[[x, { rev: 'index', file: x }]], [7]],
      ],
    );
    assert.deepStrictEqual(await viewing('gone.txt', 'HEAD'), {
      versions: [],
      sizes: [],
      notices: [plainOf(strings.diff.viewMissing('gone.txt'))],
    });
  });

  test('goes to the viewer tab showing a version of a file already when that version is viewed again, by its commit whatever names it, as viewing a file on disk goes to its tab, and opens another version in a tab of its own', async () => {
    const revs = await tempRepository(path.join(folder, 'again'));
    await revs.commit('one', { 'x.txt': 'one-' });
    const one = (await revs.git('rev-parse', 'HEAD')).trim();
    await revs.commit('two', { 'x.txt': 'two-' });
    const two = (await revs.git('rev-parse', 'HEAD')).trim();
    await withView(log, [revs.root], async (view) => {
      for (const rev of [two, 'HEAD', `${two}^`, two]) {
        await view.connection.receive({ type: 'selectTab', tab: '1' });
        await view.connection.receive({
          type: 'viewFile',
          root: revs.root,
          path: 'x.txt',
          rev,
        });
      }
      assert.deepStrictEqual(
        view.page.tabs?.tabs.flatMap((tab) =>
          tab.tool === 'viewer' ? [[tab.name, tab.folder]] : [],
        ),
        [
          ['x.txt', one.slice(0, 7)],
          ['x.txt', two.slice(0, 7)],
        ],
      );
    });
  });

  test('lists the versions of a file a viewer tab shows, and switches the tab to another and to the file on disk, the tab saved with the version it shows', async () => {
    const switching = await tempRepository(path.join(folder, 'switching'));
    await switching.commit('one', { 'y.txt': 'one-' });
    await switching.commit('two', { 'y.txt': 'twenty-' });
    const [one, two] = await switching.resolve('HEAD~1', 'HEAD');
    fs.writeFileSync(path.join(switching.root, 'y.txt'), 'working-');
    const y = path.join(switching.root, 'y.txt');
    await withView(log, [switching.root], async (view) => {
      const viewerTabs = () => {
        const tabs = view.store.get(tabsKey);
        return Array.isArray(tabs)
          ? tabs.filter(
              (tab: unknown) =>
                typeof tab === 'object' &&
                tab !== null &&
                'tool' in tab &&
                tab.tool === 'viewer',
            )
          : [];
      };
      const viewerSent = (type: string) =>
        view.page.otherTools.flatMap((sent) =>
          sent.tool === 'viewer' && sent.message.type === type
            ? [sent.message]
            : [],
        );
      await view.connection.receive({
        type: 'viewFile',
        root: switching.root,
        path: 'y.txt',
        rev: `${two}^`,
      });
      const [opened] = viewerTabs();
      assert.ok(opened !== undefined && 'id' in opened);
      const tab = String(opened.id);
      assert.deepStrictEqual(
        viewerSent('versions').map((sent) =>
          sent.type === 'versions'
            ? sent.versions.map((version) => [version.rev, version.path])
            : [],
        ),
        [
          [
            [two, y],
            [one, y],
          ],
        ],
      );
      const choose = (rev?: string) =>
        view.connection.receive({
          type: 'tool',
          tool: 'viewer',
          message: { type: 'chooseVersion', tab, ...(rev && { rev }) },
        });

      await choose(two);
      assert.deepStrictEqual(viewerTabs(), [
        { id: tab, tool: 'viewer', root: y, version: { rev: two, file: y } },
      ]);
      await choose();
      assert.deepStrictEqual(viewerTabs(), [
        { id: tab, tool: 'viewer', root: y },
      ]);
      assert.deepStrictEqual(
        viewerSent('viewing').map((sent) =>
          sent.type === 'viewing' ? sent.size : undefined,
        ),
        [4, 7, 8],
      );
    });
  });

  suite('Images', () => {
    let images: TempRepository;
    const pixel = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1]);

    beforeAll(async () => {
      images = await tempRepository(path.join(folder, 'images'));
      fs.writeFileSync(path.join(images.root, 'pixel.png'), pixel);
      fs.writeFileSync(path.join(images.root, 'data.bin'), pixel);
      await images.git('add', '.');
      await images.git('commit', '-m', 'images');
    });

    test('serves the images of the repositories open, telling one too large to preview from one it cannot serve', async () => {
      const [object] = await images.resolve('HEAD:pixel.png');
      const [data] = await images.resolve('HEAD:data.bin');
      const large = path.join(images.root, 'large.png');
      fs.writeFileSync(large, '');
      fs.truncateSync(large, maxImageSize + 1);
      try {
        await withView(log, [images.root], async ({ view }) => {
          const shown = await view.image(url(images.root, 'pixel.png', object));
          assert.strictEqual(shown.status, 200);
          assert.strictEqual(shown.headers.get('content-type'), 'image/png');
          assert.deepStrictEqual(Buffer.from(await shown.arrayBuffer()), pixel);
          const onDisk = await view.image(
            url(images.root, 'pixel.png', 'any', true),
          );
          assert.deepStrictEqual(
            Buffer.from(await onDisk.arrayBuffer()),
            pixel,
          );
          assert.strictEqual(
            (await view.image(url(images.root, 'large.png', 'any', true)))
              .status,
            413,
          );

          for (const unserved of [
            url(images.root, 'data.bin', data),
            url(images.root, 'gone.png', 'any', true),
            url(other, 'pixel.png', object),
          ]) {
            assert.strictEqual((await view.image(unserved)).status, 404);
          }
        });
      } finally {
        fs.rmSync(large);
      }
    });

    test('serves no images from folders the page names that are not open, even after the page sets their Solo', async () => {
      const plain = path.join(folder, 'plain-images');
      fs.mkdirSync(plain, { recursive: true });
      fs.writeFileSync(path.join(plain, 'pixel.png'), pixel);
      const unopened = path.join(other, 'pixel.png');
      fs.writeFileSync(unopened, pixel);
      try {
        await withView(
          log,
          [images.root],
          async ({ view, connection, store }) => {
            for (const root of [plain, other]) {
              await connection.receive({ type: 'setSolo', root, solo: true });
              assert.strictEqual(
                (await view.image(url(root, 'pixel.png', 'any', true))).status,
                404,
              );
            }
            assert.deepStrictEqual(gitState(store).get(soloKey) ?? {}, {});
          },
        );
      } finally {
        fs.rmSync(unopened);
      }
    });

    test('logs which image it failed to read', async () => {
      const gone = await tempRepository(path.join(folder, 'gone-images'));
      fs.writeFileSync(path.join(gone.root, 'pixel.png'), pixel);
      await gone.git('add', '.');
      await gone.git('commit', '-m', 'images');
      const [object] = await gone.resolve('HEAD:pixel.png');
      await withView(log, [gone.root], async ({ view }) => {
        await view.idle();
        fs.rmSync(gone.root, { recursive: true, force: true });
        assert.strictEqual(
          (await view.image(url(gone.root, 'pixel.png', object))).status,
          500,
        );
        assert.strictEqual(
          (await view.image(url(gone.root, 'pixel.png', 'any', true))).status,
          500,
        );
      });
      takeErrorsLogged(
        logged,
        /^Reading the image pixel\.png failed$/,
        /ENOENT/,
        /^Reading the image pixel\.png failed$/,
        /ENOENT/,
      );
    });

    test('refuses reading .git internals and untracked gitignored files via viewFile and diffImages disk routes, even when an older commit referencing them is selected', async () => {
      const guarded = await tempRepository(path.join(folder, 'guarded-views'));
      fs.writeFileSync(path.join(guarded.root, 'former.png'), pixel);
      fs.writeFileSync(path.join(guarded.root, 'former.txt'), 'old\n');
      await guarded.git('add', 'former.png', 'former.txt');
      await guarded.git('commit', '-m', 'old');
      const [oldHash] = await guarded.resolve('HEAD');
      await guarded.git('rm', 'former.png', 'former.txt');
      fs.writeFileSync(
        path.join(guarded.root, '.gitignore'),
        'secret.png\nsecret.txt\nformer.png\nformer.txt\n',
      );
      fs.writeFileSync(path.join(guarded.root, 'tracked.txt'), 'ok\n');
      await guarded.git('add', '.gitignore', 'tracked.txt');
      await guarded.git('commit', '-m', 'base');
      fs.writeFileSync(path.join(guarded.root, 'secret.png'), pixel);
      fs.writeFileSync(path.join(guarded.root, 'secret.txt'), 'hidden\n');
      fs.writeFileSync(path.join(guarded.root, 'former.png'), pixel);
      fs.writeFileSync(path.join(guarded.root, 'former.txt'), 'ignored\n');
      fs.writeFileSync(path.join(guarded.root, '.git', 'leak.png'), pixel);

      await withView(
        log,
        [guarded.root],
        async ({ view, connection, page }) => {
          await view.idle();
          await connection.receive({
            type: 'selectCommit',
            root: guarded.root,
            hash: oldHash,
            replace: true,
          });
          await view.idle();
          assert.strictEqual(
            (await view.image(url(guarded.root, '.git/leak.png', 'any', true)))
              .status,
            404,
          );
          assert.strictEqual(
            (await view.image(url(guarded.root, 'secret.png', 'any', true)))
              .status,
            404,
          );
          assert.strictEqual(
            (await view.image(url(guarded.root, 'former.png', 'any', true)))
              .status,
            404,
          );
          page.messages.length = 0;
          await connection.receive({
            type: 'viewFile',
            root: guarded.root,
            path: '.git/config',
          });
          await connection.receive({
            type: 'viewFile',
            root: guarded.root,
            path: 'secret.txt',
          });
          await connection.receive({
            type: 'viewFile',
            root: guarded.root,
            path: 'former.txt',
          });
          assert.deepStrictEqual(
            page.messages.flatMap((message) =>
              message.type === 'notice' ? [plainOf(message.message)] : [],
            ),
            [
              plainOf(strings.diff.viewMissing('.git/config')),
              plainOf(strings.diff.viewMissing('secret.txt')),
              plainOf(strings.diff.viewMissing('former.txt')),
            ],
          );
        },
      );
    });

    test('uses the most recently scanned untracked listing for inWorkingTree across commit and working-tree switches and rejects stale out-of-order scans', async () => {
      const repo = await tempRepository(path.join(folder, 'untracked-fresh'));
      fs.writeFileSync(path.join(repo.root, 'base.txt'), 'base\n');
      await repo.git('add', 'base.txt');
      await repo.git('commit', '-m', 'base');
      const [baseHash] = await repo.resolve('HEAD');
      fs.writeFileSync(path.join(repo.root, 'secret.png'), pixel);
      fs.writeFileSync(path.join(repo.root, 'secret.txt'), 'secret\n');

      await withView(log, [repo.root], async ({ view, connection, page }) => {
        await view.idle();
        fs.writeFileSync(
          path.join(repo.root, '.gitignore'),
          'secret.png\nsecret.txt\n',
        );
        fs.writeFileSync(path.join(repo.root, 'fresh.txt'), 'fresh\n');

        await connection.receive({
          type: 'selectCommit',
          root: repo.root,
          hash: workingTreeHash,
        });
        await connection.receive({
          type: 'selectCommit',
          root: repo.root,
          hash: baseHash,
          replace: true,
        });

        assert.strictEqual(
          (await view.image(url(repo.root, 'secret.png', 'any', true))).status,
          404,
        );
        page.messages.length = 0;
        page.otherTools.length = 0;
        await connection.receive({
          type: 'viewFile',
          root: repo.root,
          path: 'secret.txt',
        });
        assert.deepStrictEqual(
          page.messages.flatMap((message) =>
            message.type === 'notice' ? [plainOf(message.message)] : [],
          ),
          [plainOf(strings.diff.viewMissing('secret.txt'))],
        );
        await connection.receive({
          type: 'viewFile',
          root: repo.root,
          path: 'fresh.txt',
        });
        assert.ok(
          page.otherTools.some(
            (sent) => sent.tool === 'viewer' && sent.message.type === 'viewing',
          ),
        );

        await connection.receive({ type: 'selectTab', tab: '1' });
        fs.writeFileSync(
          path.join(repo.root, '.gitignore'),
          'secret.png\nsecret.txt\nfresh.txt\n',
        );
        await connection.refresh();
        page.messages.length = 0;
        await connection.receive({
          type: 'viewFile',
          root: repo.root,
          path: 'fresh.txt',
        });
        assert.deepStrictEqual(
          page.messages.flatMap((message) =>
            message.type === 'notice' ? [plainOf(message.message)] : [],
          ),
          [plainOf(strings.diff.viewMissing('fresh.txt'))],
        );

        const stub = {
          untrackedPaths: undefined as readonly string[] | undefined,
          untrackedScan: 0,
          untrackedScanApplied: 0,
        };
        const first = ++stub.untrackedScan;
        const second = ++stub.untrackedScan;
        noteUntrackedPaths(stub, second, ['newer.txt']);
        noteUntrackedPaths(stub, first, ['older.txt']);
        assert.deepStrictEqual(stub.untrackedPaths, ['newer.txt']);
      });
    });
  });
});
