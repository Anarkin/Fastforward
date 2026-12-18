import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { UserSettings } from '../../../../../shell/main/userSettings';
import {
  unattachedShell,
  type Page,
} from '../../../../../shell/main/toolContract';
import { DiffTool } from '../../../../../tools/diff/main/tool';
import { recordingLog } from '../../../../helpers/stub';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';
import { defaultSettings, waitFor } from '../../../../helpers/fixtures';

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

suite('Diff tool tab scoping and decoded copy cleanup', () => {
  test('ignores tab-scoped loadTexts, refresh, and chooseVersion messages for a tab no longer shown, and cleans up decoded copies on close and quit', async () => {
    const dir = tempFolder('diff-tab-scope-copies');
    try {
      const copiesDir = path.join(dir, 'copies');
      const utf16 = path.join(dir, 'wide.txt');
      const plain = path.join(dir, 'plain.txt');
      const copy = path.join(dir, 'copy.txt');
      fs.writeFileSync(
        utf16,
        Buffer.concat([
          Buffer.from([0xff, 0xfe]),
          Buffer.from('hello\n', 'utf16le'),
        ]),
      );
      fs.writeFileSync(plain, 'world\n');
      fs.writeFileSync(copy, 'old\n');
      const versions = [
        { rev: 'a', path: plain, date: 1, subject: 'a', gone: false },
        { rev: 'b', path: plain, date: 2, subject: 'b', gone: false },
      ];
      const tool = new DiffTool({
        log: recordingLog().log,
        userSettings: new UserSettings(defaultSettings()),
        run: () => Promise.resolve(''),
        missingGit: () => Promise.resolve(undefined),
        versionCopy: () => Promise.resolve({ kind: 'file', file: copy }),
        fileHistory: () =>
          Promise.resolve({ versions, staged: false, changed: true }),
        decodedCopies: copiesDir,
        codePage: () => Promise.resolve('utf-8'),
      });
      const chosen: string[] = [];
      tool.attach({
        ...unattachedShell,
        holds: () => true,
        setCompare: (tab) => chosen.push(tab),
      });
      const { page, messages, hasMessageType } = testPage();
      const tab1 = {
        id: '1',
        tool: 'diff' as const,
        compare: { old: utf16, new: plain },
      };
      const tab2 = {
        id: '2',
        tool: 'diff' as const,
        compare: { old: utf16, new: plain },
      };
      await tool.show(page, tab1);
      await tool.show(page, tab2);
      assert.strictEqual(fs.readdirSync(copiesDir).length, 1);

      messages.length = 0;
      await tool.receive(page, {
        type: 'chooseVersion',
        tab: '1',
        side: 'old',
        rev: 'a',
      });
      await tool.receive(page, { type: 'refresh', tab: '1' });
      await tool.receive(page, {
        type: 'loadTexts',
        tab: '1',
        requests: [{ path: 'plain.txt', side: 'new', blob: '1' }],
      });
      assert.deepStrictEqual(chosen, []);
      assert.strictEqual(hasMessageType('compare'), false);
      assert.strictEqual(hasMessageType('texts'), false);

      tool.closed(page, tab1);
      await new Promise((resolve) => setTimeout(resolve, 20));
      assert.strictEqual(fs.readdirSync(copiesDir).length, 1);

      tool.closed(page, tab2);
      await waitFor(
        () => fs.readdirSync(copiesDir).length === 0,
        'decoded copy directory removed after closing last tab referencing it',
      );
      tool.quit();
    } finally {
      removeFolder(dir);
    }
  });

  test('removes open tabs decoded copies on quit and discards copies produced by in-flight decodes after close or quit', async () => {
    const dir = tempFolder('diff-decoded-copies-lifecycle');
    try {
      const copiesDir = path.join(dir, 'copies');
      const utf16 = path.join(dir, 'wide.txt');
      const plain = path.join(dir, 'plain.txt');
      fs.writeFileSync(
        utf16,
        Buffer.concat([
          Buffer.from([0xff, 0xfe]),
          Buffer.from('hello\n', 'utf16le'),
        ]),
      );
      fs.writeFileSync(plain, 'world\n');

      const toolForQuit = new DiffTool({
        log: recordingLog().log,
        userSettings: new UserSettings(defaultSettings()),
        run: () => Promise.resolve(''),
        missingGit: () => Promise.resolve(undefined),
        versionCopy: () => Promise.reject(new Error('no copy')),
        fileHistory: () => Promise.resolve(undefined),
        decodedCopies: copiesDir,
        codePage: () => Promise.resolve('utf-8'),
      });
      toolForQuit.attach({ ...unattachedShell, holds: () => true });
      const quitPage = testPage().page;
      await toolForQuit.show(quitPage, {
        id: 'q1',
        tool: 'diff',
        compare: { old: utf16, new: plain },
      });
      assert.strictEqual(fs.readdirSync(copiesDir).length, 1);
      toolForQuit.quit();
      await waitFor(
        () => fs.readdirSync(copiesDir).length === 0,
        'decoded copy directory removed on quit while tab is still open',
      );

      let releaseCodePage: (() => void) | undefined;
      let codePageEntered: (() => void) | undefined;
      const entered = new Promise<void>((resolve) => {
        codePageEntered = resolve;
      });
      const gate = new Promise<void>((resolve) => {
        releaseCodePage = resolve;
      });
      let firstCall = true;
      const toolForRace = new DiffTool({
        log: recordingLog().log,
        userSettings: new UserSettings(defaultSettings()),
        run: () => Promise.resolve(''),
        missingGit: () => Promise.resolve(undefined),
        versionCopy: () => Promise.reject(new Error('no copy')),
        fileHistory: () => Promise.resolve(undefined),
        decodedCopies: copiesDir,
        codePage: async () => {
          if (firstCall) {
            firstCall = false;
            codePageEntered?.();
            await gate;
          }
          return 'utf-8';
        },
      });
      toolForRace.attach({ ...unattachedShell, holds: () => true });
      const racePage = testPage().page;
      const raceTab = {
        id: 'r1',
        tool: 'diff' as const,
        compare: { old: utf16, new: plain },
      };
      const showing = toolForRace.show(racePage, raceTab);
      await entered;
      toolForRace.closed(racePage, raceTab);
      releaseCodePage?.();
      await showing;
      await waitFor(
        () =>
          !fs.existsSync(copiesDir) || fs.readdirSync(copiesDir).length === 0,
        'decoded copy directory removed when decode finishes after tab close',
      );

      const secondTab = {
        id: 'r2',
        tool: 'diff' as const,
        compare: { old: utf16, new: plain },
      };
      await toolForRace.show(racePage, secondTab);
      assert.strictEqual(fs.readdirSync(copiesDir).length, 1);
      toolForRace.closed(racePage, secondTab);
      await waitFor(
        () => fs.readdirSync(copiesDir).length === 0,
        'closed zombie tab does not block later tab from releasing same copy dir',
      );
      toolForRace.quit();
    } finally {
      removeFolder(dir);
    }
  });
});
