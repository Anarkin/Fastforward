import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { Comparisons } from '../../../../../tools/diff/main/comparisons';
import { UserSettings } from '../../../../../shell/main/userSettings';
import { DiffTool } from '../../../../../tools/diff/main/tool';
import { defaultSettings, waitFor } from '../../../../helpers/fixtures';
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

  test('sendTexts decodes compared sides once for both sides and drops stale responses after version advances', async () => {
    const dir = tempFolder('diff-comparisons');
    try {
      const oldFile = path.join(dir, 'old.txt');
      const newFile = path.join(dir, 'new.txt');
      fs.writeFileSync(oldFile, 'old line\n');
      fs.writeFileSync(newFile, 'new line\n');
      let decodeCalls = 0;
      let gate: PromiseWithResolvers<void> | undefined;
      let entered: PromiseWithResolvers<void> | undefined;
      const comparisons = new Comparisons(
        recordingLog().log,
        () => Promise.resolve(''),
        () => ({
          diffLayout: 'sideBySide',
          showEntireFile: false,
          ignoreWhitespace: false,
        }),
        () => unattachedShell,
        () => Promise.reject(new Error('no copy')),
        () => Promise.resolve(undefined),
        async (read) => {
          decodeCalls += 1;
          const activeGate = gate;
          if (activeGate !== undefined) {
            entered?.resolve();
            await activeGate.promise;
          }
          return { read, encodings: {} };
        },
      );
      const { page, messages, hasMessageType } = testPage();
      await comparisons.show(page, '1', { old: oldFile, new: newFile });
      decodeCalls = 0;
      messages.length = 0;

      await comparisons.sendTexts(page, '1', [
        { path: 'a.txt', side: 'old', blob: '1' },
        { path: 'a.txt', side: 'new', blob: '2' },
        { path: 'fake-1', side: 'new', blob: '3' },
        { path: 'fake-2', side: 'old', blob: '4' },
      ]);
      assert.strictEqual(decodeCalls, 1);
      assert.strictEqual(messages.length, 1);
      assert.strictEqual(hasMessageType('texts'), true);
      const envelope = messages[0];
      const inner: unknown =
        typeof envelope === 'object' && envelope !== null
          ? Reflect.get(envelope, 'message')
          : undefined;
      const sentTexts: unknown =
        typeof inner === 'object' && inner !== null
          ? Reflect.get(inner, 'texts')
          : undefined;
      assert.ok(Array.isArray(sentTexts));
      assert.strictEqual(sentTexts.length, 2);

      messages.length = 0;
      gate = Promise.withResolvers<void>();
      entered = Promise.withResolvers<void>();
      const refreshGate = gate;
      const staleTexts = comparisons.sendTexts(page, '1', [
        { path: 'a.txt', side: 'old', blob: '1' },
      ]);
      await entered.promise;
      gate = undefined;
      entered = undefined;
      await comparisons.send(page);
      const afterSend = messages.length;
      refreshGate.resolve();
      await staleTexts;
      assert.strictEqual(messages.length, afterSend);
      assert.strictEqual(hasMessageType('texts'), false);
      comparisons.stop(page);
    } finally {
      removeFolder(dir);
    }
  });

  test('ignores spurious watch callbacks without bumping version or dropping sendTexts, handles initial-send and overlapping watch races, and reloads on real changes or stop/missing transitions', async () => {
    const dir = tempFolder('diff-watch-stamp');
    const oldFile = path.join(dir, 'old.txt');
    const newFile = path.join(dir, 'new.txt');
    fs.writeFileSync(oldFile, 'same\n');
    fs.writeFileSync(newFile, 'same\n');
    let watchedFiles: readonly string[] = [];
    let triggerWatch: (() => void) | undefined;
    let decodeGate: PromiseWithResolvers<void> | undefined;
    let decodeEntered: PromiseWithResolvers<void> | undefined;
    const stamps = new Map<string, string>([
      [oldFile, 'file:old:1'],
      [newFile, 'file:new:1'],
    ]);
    let stampWaiters: PromiseWithResolvers<void>[] = [];
    let stampGate: PromiseWithResolvers<void> | undefined;
    let stampCalls = 0;
    const flushStamps = async (expectedCalls: number) => {
      await waitFor(() => stampCalls >= expectedCalls, 'stamp calls to start');
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    };
    const comparisons = new Comparisons(
      recordingLog().log,
      () => Promise.resolve(''),
      () => ({
        diffLayout: 'sideBySide',
        showEntireFile: false,
        ignoreWhitespace: false,
      }),
      () => unattachedShell,
      () => Promise.reject(new Error('no copy')),
      () => Promise.resolve(undefined),
      async (read) => {
        const activeGate = decodeGate;
        if (activeGate !== undefined) {
          decodeEntered?.resolve();
          await activeGate.promise;
        }
        return { read, encodings: {} };
      },
      {
        watch: (files, onChange) => {
          watchedFiles = files;
          triggerWatch = onChange;
          return () => {
            triggerWatch = undefined;
          };
        },
        stamp: async (file) => {
          stampCalls += 1;
          const waiter = stampWaiters.shift();
          waiter?.resolve();
          if (stampGate !== undefined) {
            await stampGate.promise;
          }
          return stamps.get(file) ?? 'missing';
        },
      },
    );
    const { page, messages, hasMessageType } = testPage();
    try {
      stampGate = Promise.withResolvers<void>();
      const initialGate = stampGate;
      const firstStamp = Promise.withResolvers<void>();
      stampWaiters = [firstStamp];
      const showing = comparisons.show(page, '1', {
        old: oldFile,
        new: newFile,
      });
      await firstStamp.promise;
      assert.ok(triggerWatch !== undefined);
      assert.deepStrictEqual(watchedFiles, [oldFile, newFile]);
      const spuriousDuringInit = stampCalls + 2;
      stampGate = undefined;
      triggerWatch();
      await flushStamps(spuriousDuringInit);
      initialGate.resolve();
      await showing;
      assert.strictEqual(comparisons.shown.get(page)?.version, 1);
      assert.strictEqual(
        messages.filter(
          (envelope) =>
            typeof envelope === 'object' &&
            envelope !== null &&
            Reflect.get(Object(Reflect.get(envelope, 'message')), 'type') ===
              'compare',
        ).length,
        1,
      );

      messages.length = 0;
      decodeGate = Promise.withResolvers<void>();
      decodeEntered = Promise.withResolvers<void>();
      const activeDecode = decodeGate;
      const loading = comparisons.sendTexts(page, '1', [
        { path: 'new.txt', side: 'old', blob: 'a' },
        { path: 'new.txt', side: 'new', blob: 'b' },
      ]);
      await decodeEntered.promise;
      decodeGate = undefined;
      decodeEntered = undefined;
      const beforeSpurious = stampCalls;
      triggerWatch();
      await flushStamps(beforeSpurious + 2);
      activeDecode.resolve();
      await loading;
      assert.strictEqual(comparisons.shown.get(page)?.version, 1);
      assert.strictEqual(hasMessageType('compare'), false);
      assert.strictEqual(hasMessageType('texts'), true);

      messages.length = 0;
      decodeGate = Promise.withResolvers<void>();
      decodeEntered = Promise.withResolvers<void>();
      const staleDecode = decodeGate;
      const staleLoading = comparisons.sendTexts(page, '1', [
        { path: 'new.txt', side: 'old', blob: 'a' },
      ]);
      await decodeEntered.promise;
      decodeGate = undefined;
      decodeEntered = undefined;
      stamps.set(newFile, 'file:new:2');
      triggerWatch();
      triggerWatch();
      await waitFor(
        () => hasMessageType('compare'),
        'compare refreshed after real edit',
      );
      staleDecode.resolve();
      await staleLoading;
      assert.strictEqual(comparisons.shown.get(page)?.version, 2);
      assert.strictEqual(hasMessageType('texts'), false);

      messages.length = 0;
      await comparisons.refresh(page);
      assert.strictEqual(comparisons.shown.get(page)?.version, 3);
      assert.strictEqual(hasMessageType('compare'), true);

      messages.length = 0;
      stampGate = Promise.withResolvers<void>();
      const stopGate = stampGate;
      stamps.set(newFile, 'file:new:3');
      const stopWaiter = Promise.withResolvers<void>();
      stampWaiters = [stopWaiter];
      triggerWatch();
      await stopWaiter.promise;
      comparisons.stop(page);
      stampGate = undefined;
      stopGate.resolve();
      await Promise.resolve();
      await Promise.resolve();
      assert.strictEqual(hasMessageType('compare'), false);

      const missingFile = path.join(dir, 'later.txt');
      messages.length = 0;
      await comparisons.show(page, '2', { old: oldFile, new: missingFile });
      assert.ok(triggerWatch !== undefined);
      messages.length = 0;
      const beforeMissingSpurious = stampCalls;
      triggerWatch();
      await flushStamps(beforeMissingSpurious + 2);
      assert.strictEqual(hasMessageType('compare'), false);
      stamps.set(missingFile, 'file:later:1');
      triggerWatch();
      await waitFor(
        () => hasMessageType('compare'),
        'compare refreshed after missing file appeared',
      );

      messages.length = 0;
      await comparisons.show(page, '3', {
        old: oldFile,
        new: newFile,
        oldVersion: { rev: 'a'.repeat(40), file: oldFile },
        newVersion: { rev: 'b'.repeat(40), file: newFile },
      });
      assert.deepStrictEqual(watchedFiles, []);
    } finally {
      comparisons.stop(page);
      removeFolder(dir);
    }
  });

  test('default file stamp detects same-size same-mtime overwrites, deletions, and recreations on disk', async () => {
    const dir = tempFolder('diff-real-stamp');
    const oldFile = path.join(dir, 'old.txt');
    const newFile = path.join(dir, 'new.txt');
    fs.writeFileSync(oldFile, 'aaaa\n');
    fs.writeFileSync(newFile, 'aaaa\n');
    let triggerWatch: (() => void) | undefined;
    const comparisons = new Comparisons(
      recordingLog().log,
      () => Promise.resolve(''),
      () => ({
        diffLayout: 'sideBySide',
        showEntireFile: false,
        ignoreWhitespace: false,
      }),
      () => unattachedShell,
      () => Promise.reject(new Error('no copy')),
      () => Promise.resolve(undefined),
      (read) => Promise.resolve({ read, encodings: {} }),
      {
        watch: (_files, onChange) => {
          triggerWatch = onChange;
          return () => {
            triggerWatch = undefined;
          };
        },
      },
    );
    const { page, messages, hasMessageType } = testPage();
    try {
      const fixed = new Date(1_700_000_000_000);
      fs.utimesSync(newFile, fixed, fixed);
      const before = fs.statSync(newFile, { bigint: true });
      await comparisons.show(page, '1', { old: oldFile, new: newFile });
      assert.ok(triggerWatch !== undefined);
      messages.length = 0;
      fs.writeFileSync(newFile, 'bbbb\n');
      fs.utimesSync(newFile, fixed, fixed);
      const after = fs.statSync(newFile, { bigint: true });
      assert.deepStrictEqual(
        [after.ino, after.size, after.mtimeNs],
        [before.ino, before.size, before.mtimeNs],
      );
      triggerWatch();
      await waitFor(
        () => hasMessageType('compare'),
        'compare refreshed after same-size same-mtime overwrite',
      );

      messages.length = 0;
      fs.unlinkSync(newFile);
      triggerWatch();
      await waitFor(
        () => hasMessageType('compare'),
        'compare refreshed after watched file deleted',
      );

      messages.length = 0;
      fs.writeFileSync(newFile, 'cccc\n');
      triggerWatch();
      await waitFor(
        () => hasMessageType('compare'),
        'compare refreshed after deleted file recreated',
      );
    } finally {
      comparisons.stop(page);
      removeFolder(dir);
    }
  });

  test('broadcasts diff setting changes and refreshes comparisons across all open windows', async () => {
    const dir = tempFolder('diff-broadcast');
    try {
      const a = path.join(dir, 'a.txt');
      const b = path.join(dir, 'b.txt');
      fs.writeFileSync(a, 'a\n');
      fs.writeFileSync(b, 'b\n');
      const first = testPage();
      const second = testPage();
      const userSettings = new UserSettings(defaultSettings());
      const tool = new DiffTool({
        log: recordingLog().log,
        userSettings,
        run: () => Promise.resolve(''),
        missingGit: () => Promise.resolve(undefined),
        versionCopy: () => Promise.reject(new Error('No version')),
        fileHistory: () => Promise.resolve(undefined),
        decodedCopies: dir,
        codePage: () => Promise.resolve('utf-8'),
      });
      tool.attach({
        ...unattachedShell,
        pages: () => [first.page, second.page],
      });
      await tool.show(first.page, {
        id: '1',
        tool: 'diff',
        compare: { old: a, new: b },
      });
      await tool.show(second.page, {
        id: '2',
        tool: 'diff',
        compare: { old: a, new: b },
      });
      second.messages.length = 0;

      await tool.receive(first.page, {
        type: 'setIgnoreWhitespace',
        ignore: true,
      });
      assert.strictEqual(second.hasMessageType('settings'), true);
      assert.strictEqual(second.hasMessageType('compare'), true);

      second.messages.length = 0;
      await tool.receive(first.page, {
        type: 'setDiffLayout',
        layout: 'inline',
      });
      assert.strictEqual(second.hasMessageType('settings'), true);

      first.messages.length = 0;
      second.messages.length = 0;
      tool.reloadSettings();
      assert.strictEqual(first.hasMessageType('settings'), true);
      assert.strictEqual(second.hasMessageType('settings'), true);

      const unshown = testPage();
      const beforeIgnore = userSettings.settings.tools.diff.ignoreWhitespace;
      await tool.receive(unshown.page, {
        type: 'setIgnoreWhitespace',
        ignore: !beforeIgnore,
      });
      assert.strictEqual(
        userSettings.settings.tools.diff.ignoreWhitespace,
        beforeIgnore,
      );

      first.messages.length = 0;
      second.messages.length = 0;
      await userSettings.setIn('diff', 'diffLayout', 'sideBySide');
      assert.strictEqual(first.hasMessageType('settings'), true);
      assert.strictEqual(second.hasMessageType('settings'), true);

      first.messages.length = 0;
      second.messages.length = 0;
      await userSettings.setIn('diff', 'ignoreWhitespace', !beforeIgnore);
      await waitFor(
        () =>
          first.hasMessageType('compare') && second.hasMessageType('compare'),
        'external ignoreWhitespace refreshes open comparisons',
      );
      tool.quit();
    } finally {
      removeFolder(dir);
    }
  });

  test('applies a version chosen while the history of the side is listed again, and numbers each comparison anew, as both were dropped', async () => {
    const dir = tempFolder('diff-tool-choices');
    try {
      const file = path.join(dir, 'a.txt');
      const copy = path.join(dir, 'copy.txt');
      fs.writeFileSync(file, 'now\n');
      fs.writeFileSync(copy, 'before\n');
      const versions = ['c', 'b', 'a'].map((rev) => ({
        rev,
        path: file,
        date: 0,
        subject: rev,
        gone: false,
      }));
      let listing: Promise<void> = Promise.resolve();
      const tool = new DiffTool({
        log: recordingLog().log,
        userSettings: new UserSettings(defaultSettings()),
        run: () => Promise.resolve(''),
        missingGit: () => Promise.resolve(undefined),
        versionCopy: () => Promise.resolve({ kind: 'file', file: copy }),
        fileHistory: async () => {
          await listing;
          return { versions, staged: false, changed: true };
        },
        decodedCopies: dir,
        codePage: () => Promise.resolve('utf-8'),
      });
      const chosen: (string | undefined)[] = [];
      tool.attach({
        ...unattachedShell,
        holds: () => true,
        setCompare: (_tab, compared) => chosen.push(compared.oldVersion?.rev),
      });
      const { page, messages } = testPage();
      await tool.show(page, {
        id: '1',
        tool: 'diff',
        compare: { old: file, new: file, oldVersion: { rev: 'c', file } },
      });
      const gate = Promise.withResolvers<void>();
      listing = gate.promise;
      const choosing = [
        tool.receive(page, {
          type: 'chooseVersion',
          tab: '1',
          side: 'old',
          rev: 'b',
        }),
      ];
      await waitFor(() => chosen.length === 1, 'the first choice');
      choosing.push(
        tool.receive(page, {
          type: 'chooseVersion',
          tab: '1',
          side: 'old',
          rev: 'a',
        }),
      );
      await waitFor(() => chosen.length === 2, 'the second choice');
      gate.resolve();
      await Promise.all(choosing);
      assert.deepStrictEqual(chosen, ['b', 'a']);

      const numbers = messages.flatMap((envelope) => {
        const message: unknown = Reflect.get(Object(envelope), 'message');
        const compare: unknown = Reflect.get(Object(message), 'compare');
        return compare === undefined
          ? []
          : [Number(Reflect.get(Object(compare), 'version'))];
      });
      assert.ok(numbers.length >= 2);
      assert.strictEqual(new Set(numbers).size, numbers.length);
    } finally {
      removeFolder(dir);
    }
  });

  test('drops stale listVersions completions and clears listed versions when history disappears on refresh', async () => {
    const dir = tempFolder('diff-versions-race');
    try {
      const file = path.join(dir, 'a.txt');
      fs.writeFileSync(file, 'v\n');
      const v1 = [
        {
          rev: '1'.repeat(40),
          path: file,
          date: 1,
          subject: 'one',
          gone: false,
        },
      ];
      const v2 = [
        {
          rev: '2'.repeat(40),
          path: file,
          date: 2,
          subject: 'two',
          gone: false,
        },
        ...v1,
      ];
      const slowGate = Promise.withResolvers<void>();
      const slowEntered = Promise.withResolvers<void>();
      let mode: 'slow' | 'fast' | 'gone' = 'slow';
      const comparisons = new Comparisons(
        recordingLog().log,
        () => Promise.resolve(''),
        () => ({
          diffLayout: 'sideBySide',
          showEntireFile: false,
          ignoreWhitespace: false,
        }),
        () => unattachedShell,
        () => Promise.reject(new Error('no copy')),
        async () => {
          if (mode === 'slow') {
            slowEntered.resolve();
            await slowGate.promise;
            return { versions: v1, staged: false, changed: false };
          }
          if (mode === 'fast') {
            return { versions: v2, staged: false, changed: false };
          }
          return undefined;
        },
        (read) => Promise.resolve({ read, encodings: {} }),
      );
      const { page, messages } = testPage();
      const showing = comparisons.show(page, '1', { old: file, new: file });
      await slowEntered.promise;
      mode = 'fast';
      await comparisons.refresh(page);
      slowGate.resolve();
      await showing;

      const versionsMessages = () =>
        messages.flatMap((envelope) => {
          if (typeof envelope !== 'object' || envelope === null) {
            return [];
          }
          const inner: unknown = Reflect.get(envelope, 'message');
          return typeof inner === 'object' &&
            inner !== null &&
            Reflect.get(inner, 'type') === 'versions'
            ? [inner]
            : [];
        });
      assert.deepStrictEqual(
        comparisons.shown
          .get(page)
          ?.listed.old?.versions.map((each) => each.rev),
        [v2[0].rev, v1[0].rev],
      );
      assert.deepStrictEqual(
        Reflect.get(Object(versionsMessages().at(-1)), 'versions'),
        v2,
      );

      messages.length = 0;
      mode = 'gone';
      await comparisons.refresh(page);
      assert.strictEqual(comparisons.shown.get(page)?.listed.old, undefined);
      assert.strictEqual(comparisons.shown.get(page)?.listed.new, undefined);
      const cleared = versionsMessages();
      assert.strictEqual(cleared.length, 2);
      assert.deepStrictEqual(
        cleared.map((each) => [
          Reflect.get(each, 'side'),
          Reflect.get(each, 'versions'),
        ]),
        [
          ['old', []],
          ['new', []],
        ],
      );
      comparisons.stop(page);

      const decodeGate = Promise.withResolvers<void>();
      const decodeEntered = Promise.withResolvers<void>();
      let blockFirstDecode = true;
      const superseded = new Comparisons(
        recordingLog().log,
        () => Promise.resolve(''),
        () => ({
          diffLayout: 'sideBySide',
          showEntireFile: false,
          ignoreWhitespace: false,
        }),
        () => unattachedShell,
        () => Promise.reject(new Error('no copy')),
        () => Promise.resolve({ versions: v1, staged: false, changed: false }),
        async (read) => {
          if (blockFirstDecode) {
            blockFirstDecode = false;
            decodeEntered.resolve();
            await decodeGate.promise;
          }
          return { read, encodings: {} };
        },
      );
      const second = testPage();
      const opening = superseded.show(second.page, '2', {
        old: file,
        new: file,
      });
      await decodeEntered.promise;
      await superseded.send(second.page);
      decodeGate.resolve();
      await opening;
      assert.deepStrictEqual(
        superseded.shown
          .get(second.page)
          ?.listed.old?.versions.map((each) => each.rev),
        [v1[0].rev],
      );
      superseded.stop(second.page);
    } finally {
      removeFolder(dir);
    }
  });
});
