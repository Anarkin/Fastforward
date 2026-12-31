import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import { maxImageSize } from '../../../../../lib/shared/images';
import { viewedFileUrl } from '../../../../../tools/viewer/shared/files';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';
import { viewer } from './viewerFixtures';

suite('Viewer tool serving the files of a tab', () => {
  let opened: string;

  beforeEach(() => {
    opened = tempFolder('viewer');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    removeFolder(opened);
  });

  test('serves the images of a viewing tab, the file viewed and those a document shows, refusing other files, other tabs, relative paths and images too large', async () => {
    const { tool, tabs } = viewer();
    const picture = path.join(opened, 'picture.png');
    fs.writeFileSync(picture, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    fs.writeFileSync(path.join(opened, 'notes.txt'), 'not an image');
    const large = path.join(opened, 'large.png');
    const handle = fs.openSync(large, 'w');
    fs.ftruncateSync(handle, maxImageSize + 1);
    fs.closeSync(handle);
    tabs.push(
      { id: '3', tool: 'viewer', root: path.join(opened, 'readme.md') },
      { id: '4', tool: 'commander', root: opened },
    );
    const served = (tab: string, image: string) =>
      tool.file(new URL(`app://app${viewedFileUrl(tab, image)}`), null);

    const image = await served('3', picture);
    assert.strictEqual(image.status, 200);
    assert.strictEqual(image.headers.get('content-type'), 'image/png');
    assert.deepStrictEqual(
      [...new Uint8Array(await image.arrayBuffer())],
      [0x89, 0x50, 0x4e, 0x47],
    );
    assert.strictEqual(
      (await served('3', path.join(opened, 'notes.txt'))).status,
      404,
    );
    assert.strictEqual((await served('4', picture)).status, 404);
    assert.strictEqual((await served('3', 'picture.png')).status, 404);
    assert.strictEqual(
      (await served('3', path.join(opened, 'missing.png'))).status,
      404,
    );
    assert.strictEqual((await served('3', large)).status, 413);
  });

  test('serves a document only the images of its repository, or of its own folder and those below it outside one, as a document could name any image of the drive by going up its folders', async () => {
    const { tool, tabs } = viewer();
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    const repository = path.join(opened, 'repository');
    const loose = path.join(opened, 'loose');
    for (const folder of [
      path.join(repository, '.git'),
      path.join(repository, 'docs'),
      path.join(repository, 'assets'),
      path.join(loose, 'pictures'),
    ]) {
      fs.mkdirSync(folder, { recursive: true });
    }
    const inRepository = path.join(repository, 'assets', 'a.png');
    const below = path.join(loose, 'pictures', 'b.png');
    const outside = path.join(opened, 'outside.png');
    for (const image of [inRepository, below, outside]) {
      fs.writeFileSync(image, png);
    }
    tabs.push(
      { id: '3', tool: 'viewer', root: path.join(repository, 'docs', 'a.md') },
      { id: '4', tool: 'viewer', root: path.join(loose, 'b.md') },
    );
    const status = async (tab: string, image: string) =>
      (await tool.file(new URL(`app://app${viewedFileUrl(tab, image)}`), null))
        .status;

    assert.deepStrictEqual(
      [
        await status('3', inRepository),
        await status('3', outside),
        await status('4', below),
        await status('4', outside),
        await status('4', inRepository),
      ],
      [200, 404, 200, 404, 404],
    );
  });

  test('refuses images beside an extracted copy inside viewedFiles even when an ancestor contains a .git folder', async () => {
    const home = path.join(opened, 'home');
    const viewedFiles = path.join(home, 'cache', 'viewed-files');
    const extracted = path.join(viewedFiles, 'entry-1');
    const sibling = path.join(viewedFiles, 'entry-2');
    const pictures = path.join(home, 'Pictures');
    for (const folder of [
      path.join(home, '.git'),
      extracted,
      sibling,
      pictures,
    ]) {
      fs.mkdirSync(folder, { recursive: true });
    }
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    const privateImage = path.join(pictures, 'private.png');
    const siblingImage = path.join(sibling, 'other.png');
    const localImage = path.join(extracted, 'local.png');
    for (const image of [privateImage, siblingImage, localImage]) {
      fs.writeFileSync(image, png);
    }
    const { tool, tabs } = viewer({ viewedFiles });
    tabs.push({
      id: '3',
      tool: 'viewer',
      root: path.join(extracted, 'readme.md'),
    });
    for (const target of [privateImage, siblingImage, localImage]) {
      const response = await tool.file(
        new URL(`app://app${viewedFileUrl('3', target)}`),
        null,
      );
      assert.strictEqual(response.status, 404, target);
    }
  });

  test.skipIf(process.platform === 'win32')(
    'serves no image whose real path leaves the folder of the document, as a link beside it named as an image could lead anywhere',
    async () => {
      const { tool, tabs } = viewer();
      const loose = path.join(opened, 'loose');
      fs.mkdirSync(loose);
      const secret = path.join(opened, 'secret.png');
      fs.writeFileSync(secret, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      const linked = path.join(loose, 'linked.png');
      fs.symlinkSync(secret, linked);
      tabs.push({ id: '3', tool: 'viewer', root: path.join(loose, 'a.md') });

      const served = await tool.file(
        new URL(`app://app${viewedFileUrl('3', linked)}`),
        null,
      );

      assert.strictEqual(served.status, 404);
    },
  );

  test.skipIf(process.platform !== 'win32')(
    'refuses the images of a drive or share other than that of the file viewed, as a document on a share could name an image on a host of its own and have Windows sign in to it',
    async () => {
      const { tool, tabs } = viewer();
      const picture = path.join(opened, 'picture.png');
      fs.writeFileSync(picture, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      tabs.push({
        id: '3',
        tool: 'viewer',
        root: '\\\\fileserver\\team\\readme.md',
      });

      const served = await tool.file(
        new URL(`app://app${viewedFileUrl('3', picture)}`),
        null,
      );

      assert.strictEqual(served.status, 404);
    },
  );
  test.skipIf(process.platform !== 'win32')(
    'reaches no host a document on the local disk names an image on, refusing it before reading anything of its path',
    async () => {
      const { tool, tabs } = viewer();
      tabs.push({ id: '3', tool: 'viewer', root: path.join(opened, 'a.md') });
      const image = '\\\\some-host.invalid\\share\\picture.png';
      const touched: string[] = [];
      for (const name of ['realpath', 'stat', 'readFile'] as const) {
        const real = fs.promises[name].bind(fs.promises);
        vi.spyOn(fs.promises, name).mockImplementation(
          (file: fs.PathLike | fs.promises.FileHandle, ...rest: unknown[]) => {
            touched.push(typeof file === 'string' ? file : '');
            return Reflect.apply(real, fs.promises, [file, ...rest]);
          },
        );
      }

      const served = await tool.file(
        new URL(`app://app${viewedFileUrl('3', image)}`),
        null,
      );

      assert.strictEqual(served.status, 404);
      assert.deepStrictEqual(
        touched.filter((file) => file.startsWith('\\\\')),
        [],
      );
    },
  );

  test('serves a PDF only to the tab viewing it, by the ranges of bytes asked for, whatever its size', async () => {
    const { tool, tabs } = viewer();
    const book = path.join(opened, 'book.pdf');
    const other = path.join(opened, 'other.pdf');
    fs.writeFileSync(book, '%PDF-1.7 book');
    fs.writeFileSync(other, '%PDF-1.7 other');
    tabs.push({ id: '3', tool: 'viewer', root: book });
    const served = (pdf: string, range?: string) =>
      tool.file(new URL(`app://app${viewedFileUrl('3', pdf)}`), range ?? null);

    const whole = await served(book);
    assert.strictEqual(whole.status, 200);
    assert.strictEqual(whole.headers.get('content-type'), 'application/pdf');
    assert.strictEqual(whole.headers.get('accept-ranges'), 'bytes');
    assert.strictEqual(await whole.text(), '%PDF-1.7 book');
    const part = await served(book, 'bytes=0-3');
    assert.strictEqual(part.status, 206);
    assert.strictEqual(await part.text(), '%PDF');
    assert.strictEqual((await served(other)).status, 404);
  });

  test('serves MP4 and WebM videos only to the tab viewing them, supporting byte range requests', async () => {
    const { tool, tabs } = viewer();
    const clip = path.join(opened, 'capture.mp4');
    const webm = path.join(opened, 'capture.webm');
    const other = path.join(opened, 'other.mp4');
    fs.writeFileSync(clip, '0000ftypisom-mp4-video');
    fs.writeFileSync(webm, '1a45dfa3-webm');
    fs.writeFileSync(other, 'other-video');
    tabs.push(
      { id: '3', tool: 'viewer', root: clip },
      { id: '4', tool: 'viewer', root: webm },
    );
    const served = (tab: string, video: string, range?: string) =>
      tool.file(
        new URL(`app://app${viewedFileUrl(tab, video)}`),
        range ?? null,
      );

    const whole = await served('3', clip);
    assert.strictEqual(whole.status, 200);
    assert.strictEqual(whole.headers.get('content-type'), 'video/mp4');
    assert.strictEqual(whole.headers.get('accept-ranges'), 'bytes');
    assert.strictEqual(await whole.text(), '0000ftypisom-mp4-video');
    const slice = await served('3', clip, 'bytes=4-11');
    assert.strictEqual(slice.status, 206);
    assert.strictEqual(await slice.text(), 'ftypisom');
    assert.strictEqual((await served('3', other)).status, 404);
    const webmWhole = await served('4', webm);
    assert.strictEqual(webmWhole.status, 200);
    assert.strictEqual(webmWhole.headers.get('content-type'), 'video/webm');
  });

  test('serves relative images of a historical Git Markdown version from that commit rather than the working tree', async () => {
    const repo = path.join(opened, 'repo');
    fs.mkdirSync(path.join(repo, '.git'), { recursive: true });
    const readme = path.join(repo, 'readme.md');
    const diskImg = path.join(repo, 'diagram.png');
    const histReadme = path.join(opened, 'hist-readme.md');
    const histImg = path.join(opened, 'hist-diagram.png');
    const diskOnlyImg = path.join(repo, 'untracked.png');
    const hash = 'a'.repeat(40);
    fs.writeFileSync(readme, '![d](diagram.png)\n');
    fs.writeFileSync(diskImg, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x01]));
    fs.writeFileSync(diskOnlyImg, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x02]));
    fs.writeFileSync(histReadme, '![d](diagram.png)\n');
    fs.writeFileSync(histImg, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x99]));
    const { tool, page, tabs, versions } = viewer();
    versions.set(`${hash} ${readme}`, histReadme);
    versions.set(`${hash} ${diskImg}`, histImg);
    const tab = {
      id: '8',
      tool: 'viewer' as const,
      root: readme,
      version: { rev: hash, file: readme },
    };
    tabs.push(tab);
    await tool.show(page, tab);

    const servedHist = await tool.file(
      new URL(`app://app${viewedFileUrl('8', diskImg)}`),
      null,
    );
    assert.strictEqual(servedHist.status, 200);
    assert.deepStrictEqual(
      [...new Uint8Array(await servedHist.arrayBuffer())],
      [0x89, 0x50, 0x4e, 0x47, 0x99],
    );
    const servedUntracked = await tool.file(
      new URL(`app://app${viewedFileUrl('8', diskOnlyImg)}`),
      null,
    );
    assert.strictEqual(servedUntracked.status, 404);
  });

  test('opens a viewed file once with O_NONBLOCK and rejects directories', async () => {
    const plain = path.join(opened, 'plain.txt');
    fs.writeFileSync(plain, 'hello');
    const flagsSeen: (string | number | undefined)[] = [];
    const realOpen = fs.promises.open;
    Reflect.set(
      fs.promises,
      'open',
      async (target: fs.PathLike, flags?: string | number, mode?: fs.Mode) => {
        flagsSeen.push(flags);
        return realOpen(target, flags, mode);
      },
    );
    try {
      const { tool, page } = viewer();
      await tool.show(page, { id: '3', tool: 'viewer', root: plain });
      assert.deepStrictEqual(flagsSeen, [
        fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK ?? 0),
      ]);
      await tool.show(page, { id: '4', tool: 'viewer', root: opened });
      assert.ok(page.of('viewing').at(-1)?.error !== undefined);
    } finally {
      Reflect.set(fs.promises, 'open', realOpen);
    }
  });

  test('blocks versioned Markdown image requests crossing into a nested Git repository or directory symlink outside repoRoot', async () => {
    const repo = path.join(opened, 'repo');
    const nested = path.join(repo, 'nested');
    const outside = path.join(opened, 'outside');
    fs.mkdirSync(path.join(repo, '.git'), { recursive: true });
    fs.mkdirSync(path.join(nested, '.git'), { recursive: true });
    fs.mkdirSync(path.join(outside, '.git'), { recursive: true });
    const readme = path.join(repo, 'readme.md');
    const nestedImg = path.join(nested, 'secret.png');
    const histReadme = path.join(opened, 'hist-readme.md');
    const secretCopy = path.join(opened, 'secret-copy.png');
    const hash = 'b'.repeat(40);
    fs.writeFileSync(readme, '![](nested/secret.png)\n');
    fs.writeFileSync(histReadme, '![](nested/secret.png)\n');
    fs.writeFileSync(secretCopy, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x55]));
    const { tool, page, tabs, versions } = viewer();
    versions.set(`${hash} ${readme}`, histReadme);
    versions.set(`${hash} ${nestedImg}`, secretCopy);
    const tab = {
      id: '9',
      tool: 'viewer' as const,
      root: readme,
      version: { rev: hash, file: readme },
    };
    tabs.push(tab);
    await tool.show(page, tab);

    const nestedServed = await tool.file(
      new URL(`app://app${viewedFileUrl('9', nestedImg)}`),
      null,
    );
    assert.strictEqual(nestedServed.status, 404);

    if (process.platform !== 'win32') {
      const linkDir = path.join(repo, 'ext');
      fs.symlinkSync(outside, linkDir);
      const linkedImg = path.join(linkDir, 'secret.png');
      versions.set(`${hash} ${linkedImg}`, secretCopy);
      const linkedServed = await tool.file(
        new URL(`app://app${viewedFileUrl('9', linkedImg)}`),
        null,
      );
      assert.strictEqual(linkedServed.status, 404);
    }
  });
});
