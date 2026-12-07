import * as assert from 'node:assert';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import type { Notice } from '../../../../../shell/main/toolContract';
import {
  Transfers,
  type TransferAsk,
  type TransferListener,
} from '../../../../../tools/commander/main/transfers';
import type {
  TransferCommand,
  TransferEvent,
} from '../../../../../tools/commander/main/transferProtocol';
import type { TransferView } from '../../../../../tools/commander/shared/transfers';
import { strings } from '../../../../../lib/shared/strings';

const root = path.resolve('/');
const source = path.join(root, 'source');
const target = path.join(root, 'target');

function ask(names: string[], move = false): TransferAsk {
  return {
    plan: {
      sources: names.map((name) => path.join(source, name)),
      target,
      move,
    },
    folder: source,
    names,
  };
}

function transfers() {
  const shown: (TransferView | undefined)[] = [];
  const notices: Notice[] = [];
  const finished: TransferAsk[] = [];
  const processes: {
    readonly commands: TransferCommand[];
    readonly listener: TransferListener;
    disposed: boolean;
  }[] = [];
  const coordinator = new Transfers(
    (listener) => {
      const started = {
        commands: [] as TransferCommand[],
        listener,
        disposed: false,
      };
      processes.push(started);
      return {
        send: (command) => started.commands.push(command),
        dispose: () => {
          started.disposed = true;
        },
      };
    },
    {
      show: (view) => shown.push(view),
      notice: (notice) => notices.push(notice),
      finished: (done) => finished.push(done),
    },
  );
  const tell = (index: number, event: TransferEvent) =>
    processes[index].listener.event(event);
  const last = () => shown.at(-1);
  return { coordinator, shown, notices, finished, processes, tell, last };
}

const progress = {
  files: 1,
  totalFiles: 2,
  bytes: 10,
  totalBytes: 20,
  current: 'a.txt',
};

const clash = {
  name: 'a.txt',
  source: { size: 1, modified: 2 },
  target: { size: 3, modified: 4 },
  keptAs: 'a (2).txt',
};

const testing = (names: string[]): TransferAsk => ({
  ...ask(names),
  plan: { sources: [], target: source, move: false },
  archive: {
    job: 'test',
    file: path.join(source, names[0] ?? ''),
    at: source,
  },
});

suite('Transfers', () => {
  test('starts each copy or move in a process of its own, shows it counting and then its progress, and closes its dialog once done without a word, as it was shown', () => {
    const { coordinator, processes, tell, last, notices, finished } =
      transfers();
    const asked = ask(['a.txt', 'b.txt']);

    coordinator.start(asked);

    assert.deepStrictEqual(processes[0].commands, [
      { type: 'start', plan: asked.plan },
    ]);
    assert.deepStrictEqual(last(), {
      id: 1,
      move: false,
      items: 2,
      target,
      stopping: false,
    });
    tell(0, { type: 'progress', progress });
    assert.deepStrictEqual(last()?.progress, progress);
    tell(0, { type: 'done', stopped: false });
    assert.strictEqual(last(), undefined);
    assert.ok(processes[0].disposed);
    assert.deepStrictEqual(notices, []);
    assert.deepStrictEqual(finished, [asked]);
  });

  test('keeps a transfer going once its dialog is closed, showing the one started before it again, and says once it is done', () => {
    const { coordinator, tell, last, notices } = transfers();
    coordinator.start(ask(['a.txt']));
    coordinator.start(ask(['b.txt', 'c.txt'], true));
    assert.strictEqual(last()?.id, 2);

    coordinator.hide(2);
    assert.strictEqual(last()?.id, 1);
    coordinator.hide(1);
    assert.strictEqual(last(), undefined);
    tell(1, { type: 'done', stopped: false });
    tell(0, { type: 'done', stopped: false });

    assert.deepStrictEqual(notices, [
      {
        level: 'info',
        message: strings.commander.moved(strings.commander.items(2), target),
      },
      {
        level: 'info',
        message: strings.commander.copied(
          strings.commander.oneItem(path.join(source, 'a.txt')),
          target,
        ),
      },
    ]);
  });

  test('says only that a transfer whose dialog was closed failed for some items once some failed, rather than that it was done too', () => {
    const { coordinator, tell, notices } = transfers();
    coordinator.start(ask(['a.txt', 'b.txt']));
    coordinator.hide(1);
    tell(0, { type: 'failed', name: 'b.txt', reason: 'It is locked.' });
    tell(0, { type: 'done', stopped: false });

    assert.deepStrictEqual(
      notices.map(({ level }) => level),
      ['error'],
    );
  });

  test('shows a pack as packing into its archive, saying once done that it packed when its dialog was closed, what it packed without, and why it packed nothing', () => {
    const { coordinator, tell, last, notices } = transfers();
    const archive = path.join(target, 'photos.zip');
    const packing = (): TransferAsk => ({
      ...ask(['a.txt', 'docs']),
      plan: { sources: [archive], target, move: false },
      archive: { job: 'pack', file: archive },
    });
    const locked = 'The process cannot access the file : locked.txt';

    coordinator.start(packing());
    assert.deepStrictEqual(last(), {
      id: 1,
      move: false,
      archiveJob: 'pack',
      items: 2,
      target: archive,
      stopping: false,
    });
    coordinator.hide(1);
    tell(0, { type: 'warned', reason: locked });
    tell(0, { type: 'done', stopped: false });
    coordinator.start(packing());
    tell(1, { type: 'failed', name: 'photos.zip', reason: 'disk full' });
    tell(1, { type: 'done', stopped: false });

    assert.deepStrictEqual(notices, [
      {
        level: 'error',
        message: strings.commander.packedWithout(archive, locked),
      },
      {
        level: 'info',
        message: strings.commander.packed(strings.commander.items(2), archive),
      },
      {
        level: 'error',
        message: strings.commander.packFailed(archive, 'disk full'),
      },
    ]);
  });

  test('shows a delete from an archive as deleting from it, saying once done that it deleted when its dialog was closed, and why it deleted nothing', () => {
    const { coordinator, tell, last, notices } = transfers();
    const archive = path.join(target, 'photos.zip');
    const deleting = (): TransferAsk => ({
      ...ask(['docs']),
      plan: { sources: [archive], target, move: false },
      archive: { job: 'delete', file: archive },
    });

    coordinator.start(deleting());
    assert.strictEqual(last()?.archiveJob, 'delete');
    coordinator.hide(1);
    tell(0, { type: 'done', stopped: false });
    coordinator.start(deleting());
    tell(1, { type: 'failed', name: 'photos.zip', reason: 'read-only' });
    tell(1, { type: 'done', stopped: false });

    assert.deepStrictEqual(notices, [
      {
        level: 'info',
        message: strings.commander.deletedFrom(
          strings.commander.oneItem(path.join(deleting().folder, 'docs')),
          archive,
        ),
      },
      {
        level: 'error',
        message: strings.commander.deleteFromFailed(archive, 'read-only'),
      },
    ]);
  });

  test('shows a delete as deleting in its folder, saying once done that it deleted when its dialog was closed, which items could not be deleted and why, and when it stopped unexpectedly', () => {
    const { coordinator, tell, last, notices } = transfers();
    const deleting = (names: string[]): TransferAsk => ({
      plan: {
        sources: names.map((name) => path.join(source, name)),
        target: source,
        move: true,
        deletes: true,
      },
      folder: source,
      names,
      deleting: 'permanently',
    });

    coordinator.start(deleting(['docs']));
    assert.strictEqual(last()?.deleting, 'permanently');
    assert.strictEqual(last()?.target, source);
    coordinator.hide(1);
    tell(0, { type: 'done', stopped: false });
    coordinator.start(deleting(['a.txt', 'b.txt']));
    tell(1, { type: 'failed', name: 'a.txt', reason: 'It is in use' });
    tell(1, { type: 'failed', name: 'b.txt', reason: 'It is in use' });
    tell(1, { type: 'done', stopped: false });
    coordinator.start(deleting(['c.txt']));
    tell(2, { type: 'done', stopped: false, error: 'gone' });

    assert.deepStrictEqual(notices, [
      {
        level: 'info',
        message: strings.commander.deletedIn(
          strings.commander.oneItem(path.join(source, 'docs')),
          source,
        ),
      },
      {
        level: 'error',
        message: strings.commander.deleteFailedMany(
          2,
          path.join(source, 'a.txt'),
          'It is in use',
        ),
      },
      {
        level: 'error',
        message: strings.commander.deletingInStopped(source),
      },
    ]);
  });

  test('tells once every put-back of a file edited into its archive has ended, not waiting for a copy, so quitting can wait for the edits to reach the archive', async () => {
    const { coordinator, tell } = transfers();
    const putBack: TransferAsk = {
      ...ask(['notes.txt']),
      plan: { sources: [], target: source, move: false },
      archive: { job: 'update', file: path.join(source, 'a.zip') },
    };
    let ended = false;

    await coordinator.updatesEnded();
    coordinator.start(ask(['a.txt']));
    coordinator.start(putBack);
    void coordinator.updatesEnded().then(() => {
      ended = true;
    });
    await new Promise((resolve) => setImmediate(resolve));
    assert.strictEqual(ended, false);
    tell(1, { type: 'done', stopped: false });
    await new Promise((resolve) => setImmediate(resolve));
    assert.strictEqual(ended, true);
  });

  test('says once archives were tested that they passed, its dialog shown or not, which failed and why, and how many failed', () => {
    const { coordinator, tell, last, notices } = transfers();
    coordinator.start(testing(['a.zip', 'b.7z']));
    assert.strictEqual(last()?.archiveJob, 'test');
    tell(0, { type: 'done', stopped: false });
    coordinator.start(testing(['a.zip']));
    tell(1, { type: 'failed', name: 'a.zip', reason: 'CRC Failed' });
    tell(1, { type: 'done', stopped: false });
    coordinator.start(testing(['a.zip', 'b.7z']));
    tell(2, { type: 'failed', name: 'a.zip', reason: 'CRC Failed' });
    tell(2, { type: 'failed', name: 'b.7z', reason: 'Data Error' });
    tell(2, { type: 'done', stopped: false });

    assert.deepStrictEqual(notices, [
      {
        level: 'info',
        message: strings.commander.testPassed(strings.commander.items(2)),
      },
      {
        level: 'error',
        message: strings.commander.testFailed(
          path.join(source, 'a.zip'),
          'CRC Failed',
        ),
      },
      {
        level: 'error',
        message: strings.commander.testFailedMany(
          2,
          path.join(source, 'a.zip'),
          'CRC Failed',
        ),
      },
    ]);
  });

  test('says once a copy changed outside its archive was put back into it, its dialog shown or not, and why it could not be', () => {
    const { coordinator, tell, last, notices } = transfers();
    const archive = path.join(target, 'a.zip');
    const updating = (): TransferAsk => ({
      ...ask(['readme.md']),
      plan: { sources: [archive], target, move: false },
      archive: { job: 'update', file: archive },
    });

    coordinator.start(updating());
    assert.strictEqual(last()?.archiveJob, 'update');
    tell(0, { type: 'done', stopped: false });
    coordinator.start(updating());
    tell(1, { type: 'failed', name: 'a.zip', reason: 'It is read-only.' });
    tell(1, { type: 'done', stopped: false });

    assert.deepStrictEqual(notices, [
      {
        level: 'info',
        message: strings.commander.putBack(
          strings.commander.oneItem(path.join(updating().folder, 'readme.md')),
          archive,
        ),
      },
      {
        level: 'error',
        message: strings.commander.putBackFailed(archive, 'It is read-only.'),
      },
    ]);
  });

  test('says once a copy or move is done what it warned of, as a move out of an archive whose items are kept in it too', () => {
    const { coordinator, tell, notices } = transfers();
    coordinator.start(ask(['a.txt'], true));
    coordinator.hide(1);
    tell(0, { type: 'warned', reason: 'One is kept in "a.zip".' });
    tell(0, { type: 'warned', reason: 'Another is kept too.' });
    tell(0, { type: 'done', stopped: false });

    assert.deepStrictEqual(notices, [
      {
        level: 'error',
        message: 'One is kept in "a.zip". Another is kept too.',
      },
      {
        level: 'info',
        message: strings.commander.moved(
          strings.commander.oneItem(path.join(source, 'a.txt')),
          target,
        ),
      },
    ]);
  });

  test('shows a transfer that asks about an item there already, its dialog closed or not, takes only an answer to the question it asks, and sends it on', () => {
    const { coordinator, processes, tell, last } = transfers();
    coordinator.start(ask(['a.txt']));
    coordinator.start(ask(['b.txt']));
    coordinator.hide(1);
    coordinator.hide(2);

    tell(0, { type: 'clash', clash });
    assert.deepStrictEqual(last()?.clash, { ...clash, asked: 1 });
    assert.strictEqual(last()?.id, 1);

    coordinator.answer(1, 2, 'overwrite', false);
    coordinator.answer(1, 1, 'replace', false);
    coordinator.answer(1, 1, 'skip', 'yes');
    coordinator.answer(2, 1, 'skip', false);
    assert.deepStrictEqual(processes[0].commands.slice(1), []);
    assert.deepStrictEqual(processes[1].commands.slice(1), []);

    coordinator.answer(1, 1, 'keepBoth', true);
    assert.deepStrictEqual(processes[0].commands.slice(1), [
      { type: 'answer', reply: { answer: 'keepBoth', all: true } },
    ]);
    assert.strictEqual(last()?.clash, undefined);
    assert.strictEqual(last()?.id, 1);
  });

  test('takes no Overwrite to a question about an item copied onto itself, as the page offers none, sending on the other answers', () => {
    const { coordinator, processes, tell } = transfers();
    coordinator.start(ask(['a.txt']));
    tell(0, { type: 'clash', clash: { ...clash, itself: true } });

    coordinator.answer(1, 1, 'overwrite', false);
    assert.deepStrictEqual(processes[0].commands.slice(1), []);

    coordinator.answer(1, 1, 'keepBoth', false);
    assert.deepStrictEqual(processes[0].commands.slice(1), [
      { type: 'answer', reply: { answer: 'keepBoth', all: false } },
    ]);
  });

  test('stops a transfer when told to, or when its dialog is closed while it asks, showing it stopping until its process ends, then without a word', () => {
    const { coordinator, processes, tell, last, notices } = transfers();
    coordinator.start(ask(['a.txt']));
    coordinator.start(ask(['b.txt']));

    coordinator.stop(1);
    coordinator.stop(1);
    assert.deepStrictEqual(processes[0].commands.slice(1), [{ type: 'stop' }]);
    tell(1, { type: 'clash', clash });
    coordinator.hide(2);
    assert.deepStrictEqual(processes[1].commands.slice(1), [{ type: 'stop' }]);
    assert.deepStrictEqual(
      { id: last()?.id, stopping: last()?.stopping, clash: last()?.clash },
      { id: 2, stopping: true, clash: undefined },
    );

    tell(1, { type: 'done', stopped: true });
    tell(0, { type: 'done', stopped: true });
    assert.strictEqual(last(), undefined);
    assert.deepStrictEqual(notices, []);
  });

  test('says which item could not be copied or moved and why, or how many and the first of them, once done', () => {
    const { coordinator, tell, notices } = transfers();
    coordinator.start(ask(['a.txt']));
    coordinator.start(ask(['b.txt', 'c.txt', 'd.txt'], true));

    tell(0, { type: 'failed', name: 'a.txt', reason: 'It is in use' });
    tell(0, { type: 'done', stopped: false });
    tell(1, { type: 'failed', name: 'b.txt', reason: 'Access is denied' });
    tell(1, { type: 'failed', name: 'c.txt', reason: 'It is in use' });
    tell(1, { type: 'failed', name: 'd.txt', reason: 'It is in use' });
    tell(1, { type: 'done', stopped: false });

    assert.deepStrictEqual(notices, [
      {
        level: 'error',
        message: strings.commander.copyFailed(
          path.join(target, 'a.txt'),
          'It is in use',
        ),
      },
      {
        level: 'error',
        message: strings.commander.moveFailedMany(
          3,
          path.join(target, 'b.txt'),
          'Access is denied',
        ),
      },
    ]);
  });

  test('says a transfer stopped when its process ends before it does, or it ends in an error, and takes nothing from it afterwards', () => {
    const { coordinator, processes, tell, last, notices, finished } =
      transfers();
    coordinator.start(ask(['a.txt']));
    coordinator.start(ask(['b.txt'], true));

    processes[0].listener.stopped(1);
    tell(0, { type: 'done', stopped: false });
    tell(1, { type: 'done', stopped: false, error: 'Something broke' });

    assert.strictEqual(last(), undefined);
    assert.deepStrictEqual(notices, [
      { level: 'error', message: strings.commander.copyingStopped(target) },
      { level: 'error', message: strings.commander.movingStopped(target) },
    ]);
    assert.strictEqual(finished.length, 2);
  });

  test('shows the transfer it shows again to a page loaded anew, and ends every process on quitting', async () => {
    const { coordinator, processes, shown, last } = transfers();
    coordinator.start(ask(['a.txt']));
    coordinator.start(ask(['b.txt']));
    const before = shown.length;

    coordinator.resend();
    assert.strictEqual(shown.length, before + 1);
    assert.strictEqual(last()?.id, 2);
    coordinator.quit();
    await coordinator.quitEnded();
    assert.deepStrictEqual(
      processes.map((each) => each.disposed),
      [true, true],
    );
  });
});
