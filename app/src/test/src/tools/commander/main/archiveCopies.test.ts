import { brand } from '../../../../../lib/shared/brand';
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import type { Side } from '../../../../../tools/commander/shared/sides';
import { strings } from '../../../../../lib/shared/strings';
import { waitFor } from '../../../../helpers/fixtures';
import { commander, tab } from './commanderFixtures';
import { CommanderPage } from './fakePage';
import { root, at, file } from './entryFixtures';
import { withCopiesFolder, commanderInArchive } from './copiesFixtures';
import { archiveItem, zipped } from './fakeArchives';

suite('Commander tool in archives', () => {
  suite('reading its files', () => {
    let copiesFolder: string;

    withCopiesFolder((made) => {
      copiesFolder = made;
    });

    const inArchive = () => commanderInArchive(copiesFolder);

    test('removes the copy a viewer tab showed once the tab is closed, unless another open tab still shows it, and nothing outside the copies of viewed files', async () => {
      const { tool, tabs, settled } = await inArchive();
      const copyIn = (named: string) => {
        const copy = path.join(copiesFolder, 'viewed', named, 'a.txt');
        fs.mkdirSync(path.dirname(copy), { recursive: true });
        fs.writeFileSync(copy, 'a');
        return copy;
      };
      const closedAlone = copyIn('alone');
      const shared = copyIn('shared');
      const outside = path.join(copiesFolder, 'outside.txt');
      fs.writeFileSync(outside, 'o');
      tabs.push({ id: '9', tool: 'viewer', root: shared });

      for (const viewedFile of [closedAlone, shared, outside]) {
        tool.viewClosed(viewedFile);
      }
      await settled();

      assert.ok(!fs.existsSync(path.dirname(closedAlone)));
      assert.ok(fs.existsSync(shared));
      assert.ok(fs.existsSync(outside));
    });

    test('keeps the copy a viewer tab showed once the tab is closed while an editor tab edits it or a diff tab compares it, as closing the viewer deleted the file being edited', async () => {
      const { tool, tabs, settled } = await inArchive();
      const copyIn = (named: string) => {
        const copy = path.join(copiesFolder, 'viewed', named, 'a.txt');
        fs.mkdirSync(path.dirname(copy), { recursive: true });
        fs.writeFileSync(copy, 'a');
        return copy;
      };
      const edited = copyIn('edited');
      const compared = copyIn('compared');
      tabs.push({ id: '8', tool: 'editor', root: edited });
      tabs.push({
        id: '9',
        tool: 'diff',
        compare: { old: path.join(copiesFolder, 'outside.txt'), new: compared },
      });

      tool.viewClosed(edited);
      tool.viewClosed(compared);
      await settled();

      assert.ok(fs.existsSync(edited));
      assert.ok(fs.existsSync(compared));
    });

    test('views a file of an archive from a copy kept with the copies of viewed files, named as the file is', async () => {
      const { send, viewed } = await inArchive();
      await send({ type: 'view', tab: '1', side: 'right', name: 'top.txt' });

      const [copy] = viewed;
      assert.ok(copy !== undefined);
      assert.strictEqual(path.basename(copy), 'top.txt');
      assert.strictEqual(
        path.relative(path.join(copiesFolder, 'viewed'), copy).split(path.sep)
          .length,
        2,
      );
      assert.strictEqual(
        fs.readFileSync(copy, 'utf8'),
        'the top.txt of the archive',
      );
    });

    test('views a file of an archive a viewer tab shows already in that tab, from a copy taken anew so the tab shows the archive as it is now, removing the copy it showed before, and leaves the tabs of other files of the archive and an editor tab alone', async () => {
      const { send, viewed, tabs, settled } = await inArchive();
      const view = (name: string) =>
        send({ type: 'view', tab: '1', side: 'right', name });
      await view('top.txt');
      const [first] = viewed;
      assert.ok(first !== undefined);
      tabs.push({ id: '7', tool: 'viewer', root: first });
      tabs.push({ id: '8', tool: 'editor', root: first });

      await view('top.txt');
      const second = viewed[1];
      assert.ok(second !== undefined && second !== first);
      assert.deepStrictEqual(
        tabs.map((each) => [each.id, each.root]),
        [
          ['7', second],
          ['8', first],
        ],
      );
      await settled();
      assert.ok(fs.existsSync(first));
      assert.strictEqual(
        fs.readFileSync(second, 'utf8'),
        'the top.txt of the archive',
      );

      tabs.splice(1, 1);
      await view('top.txt');
      await settled();
      const third = viewed[2];
      assert.ok(third !== undefined);
      assert.deepStrictEqual(
        tabs.map((each) => each.root),
        [third],
      );
      assert.ok(!fs.existsSync(path.dirname(second)));
    });

    test('opens a file of an archive in the app the system opens it with from a copy marked as opened elsewhere, so it outlives the app until known put back, asking once it is saved whether to put it back, naming the file and its archive by their whole paths, putting it back in the dialog of copies once asked to, asking again once saved again and only while the commander is shown, and from a read-only copy for an archive that cannot be changed', async () => {
      const made = commander({ [root]: [file('a.zip')] });
      made.archived.set(at('a.zip'), [...zipped, archiveItem('inner.zip')]);
      made.archived.set(path.join(at('a.zip'), 'inner.zip'), zipped);
      made.copies.folder = copiesFolder;
      const { tool, page, send, opened, watched, change, notices } = made;
      await tool.show(page, tab);
      const opening = (name: string) =>
        send({ type: 'open', tab: '1', side: 'right', name });
      await send({
        type: 'enterArchive',
        tab: '1',
        side: 'right',
        name: 'a.zip',
      });
      await opening('docs');
      await opening('readme.md');

      const [copy] = opened;
      assert.ok(copy !== undefined);
      assert.strictEqual(path.basename(copy), 'readme.md');
      assert.deepStrictEqual(
        JSON.parse(
          fs.readFileSync(
            `${path.dirname(path.dirname(copy))}.${brand.slug}-copy.json`,
            'utf8',
          ),
        ).name,
        'docs/readme.md',
      );
      assert.strictEqual(
        fs.readFileSync(copy, 'utf8'),
        'the docs/readme.md of the archive',
      );
      assert.notStrictEqual(fs.statSync(copy).mode & 0o200, 0);
      const holding = path.dirname(copy);
      assert.ok(watched().includes(holding));
      const asked = () => page.of('askUpdate');
      const saved = async (content: string) => {
        fs.writeFileSync(copy, `${content} ${'.'.repeat(asked().length)}`);
        await Promise.all([change(holding), change(holding)]);
      };
      const name = path.join('docs', 'readme.md');

      await change(holding);
      assert.strictEqual(tool.quitNote(), undefined);
      await saved('Changed once.');
      await waitFor(() => asked().length === 1, 'the update to be asked');
      assert.strictEqual(tool.quitNote(), strings.commander.quitDropsChanges);
      await saved('Changed again before an answer.');
      await send({ type: 'updateArchive', ask: 1, update: true });
      await waitFor(() => notices.length === 1, 'the copy to be put back');
      assert.strictEqual(tool.quitNote(), undefined);
      assert.deepStrictEqual(asked(), [
        {
          type: 'askUpdate',
          ask: 1,
          name: path.join(at('a.zip'), name),
          archive: at('a.zip'),
        },
      ]);
      assert.deepStrictEqual(made.changedInArchives, [
        ['add', at('a.zip'), ['docs'], holding, ['readme.md']],
      ]);
      assert.strictEqual(
        page
          .of('transfer')
          .find((message) => message.view?.archiveJob === 'update')?.view
          ?.target,
        at('a.zip'),
      );
      assert.deepStrictEqual(notices, [
        {
          level: 'info',
          message: strings.commander.putBack(
            strings.commander.oneItem(
              path.join(at('a.zip'), 'docs', 'readme.md'),
            ),
            at('a.zip'),
          ),
        },
      ]);

      const markOfCopy = () =>
        fs.readFileSync(
          `${path.dirname(holding)}.${brand.slug}-copy.json`,
          'utf8',
        );
      const putBackMark = markOfCopy();
      await saved('Changed once put back.');
      await waitFor(() => asked().length === 2, 'the update to be asked again');
      await send({ type: 'updateArchive', ask: 2, update: false });
      await made.settled();
      assert.strictEqual(markOfCopy(), putBackMark);
      tool.hide(page);
      await saved('Changed while the commander is hidden.');
      await waitFor(
        () => tool.quitNote() === strings.commander.quitDropsChanges,
        'the change to wait for an answer while the commander is hidden',
      );
      assert.strictEqual(asked().length, 2);
      await tool.show(page, tab);
      await waitFor(() => asked().length === 3, 'the update to be asked');
      assert.strictEqual(made.changedInArchives.length, 1);

      await opening('..');
      await send({
        type: 'enterArchive',
        tab: '1',
        side: 'right',
        name: 'inner.zip',
      });
      await opening('top.txt');
      const fromInner = opened.at(-1);
      assert.ok(fromInner !== undefined && fromInner !== copy);
      assert.strictEqual(fs.statSync(fromInner).mode & 0o222, 0);
      assert.ok(!watched().includes(path.dirname(fromInner)));
    });

    test('edits a file of an archive on F4 in a copy kept with the copies of viewed files, putting it back in the dialog of copies each time it is saved, without asking, and edits one of an archive that cannot be changed read-only', async () => {
      const made = commander({ [root]: [file('a.zip')] });
      made.archived.set(at('a.zip'), [...zipped, archiveItem('inner.zip')]);
      made.archived.set(path.join(at('a.zip'), 'inner.zip'), zipped);
      made.copies.folder = copiesFolder;
      const { tool, page, send, edited, tabs, settled } = made;
      await tool.show(page, tab);
      await send({
        type: 'enterArchive',
        tab: '1',
        side: 'right',
        name: 'a.zip',
      });
      await send({
        type: 'editFile',
        tab: '1',
        side: 'right',
        name: 'top.txt',
      });
      const [copy] = edited;
      assert.ok(copy !== undefined);
      assert.strictEqual(path.basename(copy), 'top.txt');
      assert.strictEqual(
        path.relative(path.join(copiesFolder, 'viewed'), copy).split(path.sep)
          .length,
        2,
      );
      const editTab = (id: string, copied: string) => {
        tabs.push({ id, tool: 'editor', root: copied });
        return tool.readOnlyCopy(copied);
      };
      assert.strictEqual(editTab('7', copy), false);
      const text = fs.readFileSync(copy, 'utf8');
      assert.strictEqual(text, 'the top.txt of the archive');
      const save = async (insert: string) => {
        fs.writeFileSync(copy, `${insert}${fs.readFileSync(copy, 'utf8')}`);
        const put = tool.copySaved(copy);
        await settled();
        return put;
      };
      assert.strictEqual(await save('Changed: '), true);
      assert.strictEqual(
        fs.readFileSync(copy, 'utf8'),
        'Changed: the top.txt of the archive',
      );
      assert.deepStrictEqual(made.changedInArchives, [
        ['add', at('a.zip'), [], path.dirname(copy), ['top.txt']],
      ]);
      made.copies.addRefused = 'Access is denied.';
      assert.strictEqual(await save('Refused: '), false);
      made.copies.addRefused = undefined;
      assert.strictEqual(await save('Again: '), true);
      assert.strictEqual(made.changedInArchives.length, 3);
      assert.deepStrictEqual(page.of('askUpdate'), []);

      await tool.show(page, tab);
      await send({ type: 'newFile', tab: '1', side: 'right', name: 'new.txt' });
      const newCopy = edited.at(-1);
      assert.ok(newCopy !== undefined && path.basename(newCopy) === 'new.txt');
      assert.ok(!fs.existsSync(newCopy));
      editTab('9', newCopy);
      fs.writeFileSync(newCopy, 'new');
      void tool.copySaved(newCopy);
      await settled();
      assert.strictEqual(fs.readFileSync(newCopy, 'utf8'), 'new');
      assert.deepStrictEqual(made.changedInArchives.at(-1), [
        'add',
        at('a.zip'),
        [],
        path.dirname(newCopy),
        ['new.txt'],
      ]);

      await tool.show(page, tab);
      await send({
        type: 'enterArchive',
        tab: '1',
        side: 'right',
        name: 'inner.zip',
      });
      await send({
        type: 'editFile',
        tab: '1',
        side: 'right',
        name: 'top.txt',
      });
      const fromInner = edited.at(-1);
      assert.ok(fromInner !== undefined && fromInner !== copy);
      assert.strictEqual(editTab('8', fromInner), true);
    });

    test('asks for the password before creating a new file in an encrypted archive and refuses to open if cancelled', async () => {
      const made = commander({ [root]: [file('secret.zip')] });
      made.archived.set(at('secret.zip'), [
        { ...archiveItem('locked.txt'), encrypted: true },
      ]);
      made.copies.folder = copiesFolder;
      const { tool, page, send, edited } = made;
      await tool.show(page, tab);
      await send({
        type: 'enterArchive',
        tab: '1',
        side: 'right',
        name: 'secret.zip',
      });

      const creating = send({
        type: 'newFile',
        tab: '1',
        side: 'right',
        name: 'secret-new.txt',
      });
      await waitFor(
        () => page.of('askPassword').length === 1,
        'password prompt for new file in encrypted archive',
      );
      const ask = page.of('askPassword')[0].ask;
      await send({ type: 'password', ask });
      await creating;
      assert.deepStrictEqual(edited, []);

      const retry = send({
        type: 'newFile',
        tab: '1',
        side: 'right',
        name: 'secret-new.txt',
      });
      await waitFor(
        () => page.of('askPassword').length === 2,
        'second password prompt for new file',
      );
      await send({
        type: 'password',
        ask: page.of('askPassword')[1].ask,
        password: 'pw',
      });
      await retry;
      assert.strictEqual(edited.length, 1);
      assert.strictEqual(path.basename(edited[0]), 'secret-new.txt');

      const copy = edited[0];
      fs.writeFileSync(copy, 'top secret');
      made.archives.usePassword(at('secret.zip'), undefined);
      const saving = tool.copySaved(copy);
      await waitFor(
        () => page.of('askPassword').length === 3,
        'password prompt on save after password cleared',
      );
      tool.viewClosed(copy);
      assert.strictEqual(fs.existsSync(copy), true);
      await send({ type: 'password', ask: page.of('askPassword')[2].ask });
      assert.strictEqual(await saving, false);
      await waitFor(
        () => !fs.existsSync(copy),
        'deferred removal of edited copy once putBack finishes',
      );
      assert.deepStrictEqual(made.changedInArchives, []);

      await tool.show(page, tab);
      const second = send({
        type: 'newFile',
        tab: '1',
        side: 'right',
        name: 'hidden-save.txt',
      });
      await waitFor(
        () => page.of('askPassword').length === 4,
        'password prompt for second new file',
      );
      await send({
        type: 'password',
        ask: page.of('askPassword')[3].ask,
        password: 'pw',
      });
      await second;
      const hiddenCopy = edited[1];
      fs.writeFileSync(hiddenCopy, 'secret while commander hidden');
      tool.hide(page);
      made.archives.usePassword(at('secret.zip'), undefined);
      const hiddenSave = tool.copySaved(hiddenCopy);
      await waitFor(
        () => page.of('askPassword').length === 5,
        'password prompt on save while commander tab is hidden in live window',
      );
      await send({ type: 'password', ask: page.of('askPassword')[4].ask });
      assert.strictEqual(await hiddenSave, false);

      page.disposed = true;
      made.copies.addRefused = strings.commander.noPasswordGiven;
      const disposedSave = tool.copySaved(hiddenCopy);
      await made.settled();
      assert.strictEqual(await disposedSave, false);
      assert.strictEqual(page.of('askPassword').length, 5);
    });

    test('goes back to the tab editing a file of an archive on F4 again, rather than editing a second copy whose save would undo the edits saved from the first, and takes a copy again once that tab is closed', async () => {
      const made = commander({ [root]: [file('a.zip')] });
      made.archived.set(at('a.zip'), zipped);
      made.copies.folder = copiesFolder;
      const { tool, page, send, edited, tabs } = made;
      await tool.show(page, tab);
      await send({
        type: 'enterArchive',
        tab: '1',
        side: 'right',
        name: 'a.zip',
      });
      const editFile = (name: string) =>
        send({ type: 'editFile', tab: '1', side: 'right', name });
      await editFile('top.txt');
      const [copy] = edited;
      assert.ok(copy !== undefined);
      tabs.push({ id: '7', tool: 'editor', root: copy });
      await editFile('top.txt');
      assert.deepStrictEqual(edited, [copy, copy]);
      assert.strictEqual(
        fs.readdirSync(path.join(copiesFolder, 'viewed')).length,
        1,
      );
      tabs.splice(0);
      await editFile('top.txt');
      assert.strictEqual(edited.length, 3);
      assert.notStrictEqual(edited[2], copy);

      await send({ type: 'newFile', tab: '1', side: 'right', name: 'new.txt' });
      const newCopy = edited.at(-1);
      assert.ok(newCopy !== undefined);
      tabs.push({ id: '9', tool: 'editor', root: newCopy });
      await send({ type: 'newFile', tab: '1', side: 'right', name: 'new.txt' });
      assert.strictEqual(edited.at(-1), newCopy);
    });

    test('stops watching a copy opened from an archive once no side of an open tab shows the archive, making it read-only, so a change saved to it is not lost unnoticed', async () => {
      const made = commander({ [root]: [file('a.zip')] });
      made.archived.set(at('a.zip'), zipped);
      made.copies.folder = copiesFolder;
      const { tool, page, send, opened, watched, change } = made;
      await tool.show(page, tab);
      const enter = (side: Side) =>
        send({ type: 'enterArchive', tab: '1', side, name: 'a.zip' });
      const opening = (side: Side, name: string) =>
        send({ type: 'open', tab: '1', side, name });
      await enter('right');
      await enter('left');
      await opening('right', 'top.txt');
      const [copy] = opened;
      assert.ok(copy !== undefined);
      const holding = path.dirname(copy);

      await opening('right', '..');
      assert.ok(watched().includes(holding));
      assert.notStrictEqual(fs.statSync(copy).mode & 0o200, 0);
      await opening('left', 'docs');
      assert.ok(watched().includes(holding));

      await opening('left', '..');
      await opening('left', '..');
      await made.settled();
      assert.ok(!watched().includes(holding));
      assert.strictEqual(fs.statSync(copy).mode & 0o222, 0);

      await enter('right');
      await opening('right', 'top.txt');
      const again = opened.at(-1);
      assert.ok(again !== undefined && again !== copy);
      assert.ok(watched().includes(path.dirname(again)));
      tool.closed(page, tab);
      await made.settled();
      assert.ok(!watched().includes(path.dirname(again)));
      assert.strictEqual(fs.statSync(again).mode & 0o222, 0);
      await change(path.dirname(again));
      assert.deepStrictEqual(page.of('askUpdate'), []);
    });

    test('asks whether to put a changed copy back in one window alone, the one in front while it shows a commander, or else another that shows one', async () => {
      const made = commander({ [root]: [file('a.zip')] });
      made.archived.set(at('a.zip'), zipped);
      made.copies.folder = copiesFolder;
      const { tool, page, send, opened, change, focus } = made;
      const other = new CommanderPage();
      await tool.show(page, tab);
      await tool.show(other, { id: '2', tool: 'commander' });
      focus(other);
      await send({
        type: 'enterArchive',
        tab: '1',
        side: 'right',
        name: 'a.zip',
      });
      await send({ type: 'open', tab: '1', side: 'right', name: 'docs' });
      await send({ type: 'open', tab: '1', side: 'right', name: 'readme.md' });
      const [copy] = opened;
      assert.ok(copy !== undefined);
      const holding = path.dirname(copy);
      await change(holding);
      fs.writeFileSync(copy, 'Changed.');
      await Promise.all([change(holding), change(holding)]);
      await waitFor(
        () => other.of('askUpdate').length === 1,
        'the update to be asked',
      );
      assert.deepStrictEqual(page.of('askUpdate'), []);

      tool.hide(other);
      await tool.show(page, tab);
      assert.strictEqual(page.of('askUpdate').length, 1);
      assert.strictEqual(other.of('askUpdate').length, 1);
    });

    test('puts a copy back where it was opened from, though the side went on to a folder with a file of its name while it was taken out', async () => {
      const made = commander({ [root]: [file('a.zip')] });
      made.archived.set(at('a.zip'), [
        archiveItem('docs/readme.md'),
        archiveItem('notes/readme.md'),
      ]);
      made.copies.folder = copiesFolder;
      const { tool, page, send, opened, change, extractsHeld } = made;
      await tool.show(page, tab);
      const opening = (name: string) =>
        send({ type: 'open', tab: '1', side: 'right', name });
      await send({
        type: 'enterArchive',
        tab: '1',
        side: 'right',
        name: 'a.zip',
      });
      await opening('docs');
      const held = Promise.withResolvers<void>();
      extractsHeld.until = held.promise;

      const readme = opening('readme.md');
      await opening('..');
      await opening('notes');
      held.resolve();
      await readme;
      const [copy] = opened;
      assert.ok(copy !== undefined);
      fs.writeFileSync(copy, 'Changed.');
      await change(path.dirname(copy));
      await waitFor(
        () => page.of('askUpdate').length === 1,
        'the update to be asked',
      );
      await send({ type: 'updateArchive', ask: 1, update: true });
      await waitFor(
        () => made.changedInArchives.length === 1,
        'the copy to be put back',
      );

      assert.strictEqual(
        page.of('askUpdate')[0]?.name,
        path.join(at('a.zip'), 'docs', 'readme.md'),
      );
      assert.deepStrictEqual(made.changedInArchives, [
        ['add', at('a.zip'), ['docs'], path.dirname(copy), ['readme.md']],
      ]);
    });

    test('compares a file of an archive with one on disk from a copy of it, the first named the old side', async () => {
      const { send, compared } = await inArchive();
      await send({
        type: 'compare',
        tab: '1',
        files: [
          { side: 'right', folder: at('a.zip'), name: 'top.txt' },
          { side: 'left', folder: root, name: 'notes.txt' },
        ],
      });

      const [comparing] = compared;
      assert.ok(comparing !== undefined);
      assert.strictEqual(
        fs.readFileSync(comparing.old, 'utf8'),
        'the top.txt of the archive',
      );
      assert.strictEqual(comparing.new, at('notes.txt'));
      assert.ok(
        comparing.old.startsWith(
          `${path.join(copiesFolder, 'viewed')}${path.sep}`,
        ),
        `${comparing.old} is no copy of a file viewed, which the diff tab keeps once the app starts again, as the folders of the work of the archives are cleared as it quits`,
      );
    });

    test('compares a file of an archive a diff tab compares already in that tab, from a copy taken anew so the tab compares the archive as it is now, and another pair in a tab of its own', async () => {
      const { send, compared, tabs } = await inArchive();
      const compare = (other: string) =>
        send({
          type: 'compare',
          tab: '1',
          files: [
            { side: 'right', folder: at('a.zip'), name: 'top.txt' },
            { side: 'left', folder: root, name: other },
          ],
        });
      await compare('notes.txt');
      const [first] = compared;
      assert.ok(first !== undefined);
      tabs.push({ id: '7', tool: 'diff', compare: first });

      await compare('notes.txt');
      const second = compared[1];
      assert.ok(second !== undefined && second.old !== first.old);
      assert.deepStrictEqual(
        tabs.map((each) => [each.id, each.compare]),
        [['7', second]],
      );

      await compare('other.txt');
      assert.deepStrictEqual(
        tabs.map((each) => [each.id, each.compare]),
        [['7', second]],
      );
    });

    test('says git keeps no earlier version of a file of an archive compared alone, opening nothing', async () => {
      const { send, openedIn, notices } = await inArchive();
      await send({
        type: 'compare',
        tab: '1',
        files: [{ side: 'right', folder: at('a.zip'), name: 'top.txt' }],
      });

      assert.deepStrictEqual(openedIn, []);
      assert.deepStrictEqual(notices, [
        {
          level: 'info',
          message: strings.diff.noEarlierVersion(
            path.join(at('a.zip'), 'top.txt'),
          ),
        },
      ]);
    });

    test('puts copies of the files and folders of an archive asked for on the clipboard, the folders whole', async () => {
      const { send, clipboard } = await inArchive();
      await send({
        type: 'copyToClipboard',
        tab: '1',
        side: 'right',
        names: ['docs', 'top.txt'],
      });

      assert.deepStrictEqual(
        clipboard.files.map((copy) => path.basename(copy)).toSorted(),
        ['docs', 'top.txt'],
      );
      const docs = clipboard.files.find(
        (copy) => path.basename(copy) === 'docs',
      );
      assert.ok(docs !== undefined);
      assert.ok(fs.existsSync(path.join(docs, 'deep', 'notes.md')));
    });

    test('forgets edited copy tracking and releases the archive once the editor tab closes', async () => {
      const { tool, send, edited, tabs, releasedArchives } = await inArchive();
      await send({
        type: 'editFile',
        tab: '1',
        side: 'right',
        name: 'top.txt',
      });
      const [copy] = edited;
      assert.ok(copy !== undefined);
      tabs.push({ id: '7', tool: 'editor', root: copy });
      await send({ type: 'open', tab: '1', side: 'right', name: '..' });
      assert.ok(releasedArchives.at(-1)?.kept.includes(at('a.zip')));

      tabs.splice(0);
      releasedArchives.length = 0;
      tool.viewClosed(copy);
      assert.deepStrictEqual(releasedArchives, [
        { candidates: [at('a.zip')], kept: [root, root] },
      ]);
    });

    test('refuses with nothingTakenOut and removes the extracted folder when every extracted archive item is rejected', async () => {
      const outside = path.join(copiesFolder, 'outside');
      fs.mkdirSync(outside, { recursive: true });
      const made = await inArchive();
      const viewedDir = path.join(copiesFolder, 'viewed');
      made.copies.onExtracted = (extractedFolder) => {
        fs.rmSync(path.join(extractedFolder, 'top.txt'), { force: true });
        fs.symlinkSync(
          outside,
          path.join(extractedFolder, 'top.txt'),
          'junction',
        );
      };

      await made.send({
        type: 'view',
        tab: '1',
        side: 'right',
        name: 'top.txt',
      });

      assert.deepStrictEqual(made.viewed, []);
      assert.deepStrictEqual(made.notices, [
        {
          level: 'error',
          message: strings.commander.couldNotExtract(
            strings.commander.nothingTakenOut,
          ),
        },
      ]);
      assert.deepStrictEqual(
        fs.existsSync(viewedDir) ? fs.readdirSync(viewedDir) : [],
        [],
      );
    });

    test('opens an archive file named after the copy mark without overwriting its extracted contents', async () => {
      const markFileName = `.${brand.slug}-copy.json`;
      const made = commander({ [root]: [file('a.zip')] });
      made.archived.set(at('a.zip'), [archiveItem(markFileName)]);
      made.copies.folder = copiesFolder;
      const { tool, page, send, opened } = made;
      await tool.show(page, tab);
      await send({
        type: 'enterArchive',
        tab: '1',
        side: 'right',
        name: 'a.zip',
      });
      await send({
        type: 'open',
        tab: '1',
        side: 'right',
        name: markFileName,
      });

      const [copy] = opened;
      assert.ok(copy !== undefined);
      assert.strictEqual(path.basename(copy), markFileName);
      assert.strictEqual(
        fs.readFileSync(copy, 'utf8'),
        `the ${markFileName} of the archive`,
      );
      const siblingMark = `${path.dirname(copy)}.${brand.slug}-copy.json`;
      assert.deepStrictEqual(
        JSON.parse(fs.readFileSync(siblingMark, 'utf8')).name,
        markFileName,
      );
    });
  });
});
