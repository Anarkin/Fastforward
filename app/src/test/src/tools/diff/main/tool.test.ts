import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { UserSettings } from '../../../../../shell/main/userSettings';
import { DiffTool } from '../../../../../tools/diff/main/tool';
import { defaultSettings } from '../../../../helpers/fixtures';
import {
  unattachedShell,
  type Page,
  type Tab,
} from '../../../../../shell/main/toolContract';
import { recordingLog } from '../../../../helpers/stub';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';
import type { Sentence } from '../../../../../lib/shared/sentences';
import { strings } from '../../../../../lib/shared/strings';

function testPage() {
  const messages: unknown[] = [];
  const page: Page = {
    post: (message) => messages.push(message),
    disposed: false,
  };
  const hasMessageType = (type: string) =>
    messages.some((envelope) => {
      if (typeof envelope !== 'object' || envelope === null) {
        return false;
      }
      const inner: unknown = Reflect.get(envelope, 'message');
      return (
        typeof inner === 'object' &&
        inner !== null &&
        Reflect.get(inner, 'type') === type
      );
    });
  return { page, messages, hasMessageType };
}

suite('Diff tool', () => {
  test('tells the files a tab compared once it is closed, so a copy taken out of an archive to compare goes once nothing shows it, as the copies of files viewed go', () => {
    const closed: string[] = [];
    const page: Page = { post: () => undefined, disposed: false };
    const tool = new DiffTool({
      log: recordingLog().log,
      userSettings: new UserSettings(defaultSettings()),
      run: () => Promise.reject(new Error('No git is run.')),
      missingGit: () => Promise.resolve(undefined),
      versionCopy: () => Promise.reject(new Error('No version is read.')),
      fileHistory: () => Promise.resolve(undefined),
      decodedCopies: 'decoded',
      codePage: () => Promise.resolve('utf-8'),
      closed: (file) => closed.push(file),
    });

    tool.closed(page, {
      id: '7',
      tool: 'diff',
      compare: { old: 'copies/a/old.txt', new: 'notes.txt' },
    });
    tool.closed(page, { id: '8', tool: 'diff', root: 'repo' });

    assert.deepStrictEqual(closed, ['copies/a/old.txt', 'notes.txt']);
  });

  test('cancels in-flight show across await missingGit on hide, closed, or superseding show, and hides another page showing the same tab', async () => {
    const dir = tempFolder('diff-tool');
    try {
      const a = path.join(dir, 'a.txt');
      const b = path.join(dir, 'b.txt');
      fs.writeFileSync(a, 'alpha\n');
      fs.writeFileSync(b, 'beta\n');
      const gates: PromiseWithResolvers<Sentence | undefined>[] = [];
      let runs = 0;
      let historyCalls = 0;
      const notices: unknown[] = [];
      const tool = new DiffTool({
        log: recordingLog().log,
        userSettings: new UserSettings(defaultSettings()),
        run: () => {
          runs += 1;
          return Promise.resolve('');
        },
        missingGit: () => {
          const gate = Promise.withResolvers<Sentence | undefined>();
          gates.push(gate);
          return gate.promise;
        },
        versionCopy: () => Promise.reject(new Error('No version is read.')),
        fileHistory: () => {
          historyCalls += 1;
          return Promise.resolve(undefined);
        },
        decodedCopies: dir,
        codePage: () => Promise.resolve('utf-8'),
      });
      tool.attach({
        ...unattachedShell,
        holds: () => true,
        notice: (page, notice) => notices.push({ page, notice }),
      });

      const tab1: Tab = { id: '1', tool: 'diff', compare: { old: a, new: b } };
      const tab2: Tab = { id: '2', tool: 'diff', compare: { old: b, new: a } };

      const first = testPage();
      const hiding = tool.show(first.page, tab1);
      assert.strictEqual(tool.shows(first.page, tab1), true);
      tool.hide(first.page);
      assert.strictEqual(first.hasMessageType('hide'), true);
      gates[0]?.resolve(strings.messages.couldNotCompare(a, b, 'git missing'));
      await hiding;
      assert.strictEqual(tool.shows(first.page, tab1), false);
      assert.strictEqual(runs, 0);
      assert.strictEqual(historyCalls, 0);
      assert.deepStrictEqual(notices, []);

      const second = testPage();
      const closing = tool.show(second.page, tab1);
      tool.closed(second.page, tab1);
      gates[1]?.resolve(undefined);
      await closing;
      assert.strictEqual(tool.shows(second.page, tab1), false);
      assert.strictEqual(runs, 0);
      assert.strictEqual(historyCalls, 0);

      const third = testPage();
      const stale = tool.show(third.page, tab1);
      const newer = tool.show(third.page, tab2);
      gates[3]?.resolve(undefined);
      await newer;
      gates[2]?.resolve(undefined);
      await stale;
      assert.strictEqual(tool.shows(third.page, tab2), true);
      assert.strictEqual(tool.shows(third.page, tab1), false);

      const other = testPage();
      const moved = tool.show(other.page, tab2);
      assert.strictEqual(tool.shows(third.page, tab2), false);
      assert.strictEqual(third.hasMessageType('hide'), true);
      gates[4]?.resolve(undefined);
      await moved;
      assert.strictEqual(tool.shows(other.page, tab2), true);
      tool.quit();
    } finally {
      removeFolder(dir);
    }
  });
});
