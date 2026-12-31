import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  flowLimits,
  type FlowLimits,
} from '../../../../../tools/terminal/main/flowControl';
import type {
  HostEvent,
  ShellLaunch,
} from '../../../../../tools/terminal/main/hostProtocol';
import { Terminal } from '@xterm/headless';
import { PtyHost } from '../../../../../tools/terminal/main/sessions';
import { strings } from '../../../../../lib/shared/strings';
import type { WindowsPty } from '../../../../../tools/terminal/shared/protocol';
import { fakePtys } from '../../../../helpers/fakePty';
import { fakeTimer } from '../../../../helpers/fakeTimer';
import { until } from '../../../../helpers/fixtures';

const launch: ShellLaunch = {
  file: 'zsh',
  args: ['-l'],
  cwd: '/work',
  env: { TERM: 'xterm-256color' },
};

const textAt = (terminal: Terminal, line: number) =>
  terminal.buffer.active.getLine(line)?.translateToString(true);

function host(limits: Partial<FlowLimits> = {}, windowsPty?: WindowsPty) {
  const ptys = fakePtys();
  const clock = fakeTimer();
  const events: HostEvent[] = [];
  const ptyHost = new PtyHost(
    ptys.spawn,
    (event) => events.push(event),
    { ...flowLimits, ...limits },
    clock.timer,
    windowsPty,
    windowsPty === undefined
      ? { platform: 'linux', hostname: 'box' }
      : { platform: 'win32', hostname: 'box' },
  );
  const start = (columns = 80, rows = 24) =>
    ptyHost.receive({
      type: 'spawn',
      id: '1',
      launch,
      columns,
      rows,
      scrollback: 1000,
    });
  const attach = async (columns = 80, rows = 24) => {
    const before = events.length;
    ptyHost.receive({
      type: 'attach',
      id: '1',
      columns,
      rows,
      scrollback: 1000,
    });
    await until(() =>
      events.slice(before).some((event) => event.type === 'screen'),
    );
    return events.slice(before).find((event) => event.type === 'screen');
  };
  const outputs = () =>
    events.flatMap((event) => (event.type === 'output' ? [event.data] : []));
  const folders = () =>
    events.flatMap((event) => (event.type === 'folder' ? [event.folder] : []));
  return { ptyHost, ptys, clock, events, start, attach, outputs, folders };
}

suite('Terminal sessions', () => {
  test('starts the shell asked for at the size asked for', () => {
    const { ptys, start } = host();
    start(100, 30);
    const [pty] = ptys.spawned;
    assert.deepStrictEqual(
      [pty.launch, pty.columns, pty.rows],
      [launch, 100, 30],
    );
  });

  test('sends a page what the shell printed before it attached as the screen, and what it prints after as output', async () => {
    const { ptys, clock, events, start, attach, outputs } = host();
    start();
    ptys.last().print('before');
    await clock.fire();
    assert.deepStrictEqual(outputs(), []);
    const screen = await attach();
    assert.ok(
      screen?.type === 'screen' && screen.data.includes('before'),
      JSON.stringify(screen),
    );
    ptys.last().print('after');
    await clock.fire();
    assert.deepStrictEqual(outputs(), ['after']);
    assert.strictEqual(events.at(-1)?.type, 'output');
  });

  test('batches what the shell prints until the batch time passes, or sends it at once when the batch is full', async () => {
    const { ptys, clock, start, attach, outputs } = host({ batchChars: 6 });
    start();
    await attach();
    ptys.last().print('ab');
    ptys.last().print('cd');
    assert.deepStrictEqual(outputs(), []);
    assert.deepStrictEqual(
      clock.waiting().map((entry) => entry.ms),
      [flowLimits.batchMilliseconds],
    );
    await clock.fire();
    assert.deepStrictEqual(outputs(), ['abcd']);
    ptys.last().print('efghij');
    assert.deepStrictEqual(outputs(), ['abcd', 'efghij']);
  });

  test('holds what the shell prints while the screen is copied for a page, and sends it right after the screen', async () => {
    const { ptyHost, ptys, clock, events, start } = host();
    start();
    ptyHost.receive({
      type: 'attach',
      id: '1',
      columns: 80,
      rows: 24,
      scrollback: 1000,
    });
    ptys.last().print('meanwhile');
    await clock.fire();
    await until(() => events.some((event) => event.type === 'output'));
    const [screen, output] = events;
    assert.strictEqual(screen.type, 'screen');
    assert.ok(screen.type === 'screen' && !screen.data.includes('meanwhile'));
    assert.deepStrictEqual(output, {
      type: 'output',
      id: '1',
      data: 'meanwhile',
    });
  });

  test('sends one screen when a page attaches again before the first screen is copied', async () => {
    const { ptyHost, events, start, attach } = host();
    start();
    ptyHost.receive({
      type: 'attach',
      id: '1',
      columns: 80,
      rows: 24,
      scrollback: 1000,
    });
    await attach();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.strictEqual(
      events.filter((event) => event.type === 'screen').length,
      1,
    );
  });

  test('sends a page attaching again the line the page before it was scrolled back to and the text selected there, followed through what the shell printed meanwhile, and neither once the page is at the end and selects nothing', async () => {
    const { ptyHost, ptys, clock, start, attach, outputs } = host();
    start(80, 5);
    await attach(80, 5);
    ptys
      .last()
      .print(
        Array.from({ length: 30 }, (_, index) => `line ${index}`).join('\r\n'),
      );
    await clock.fire();
    for (const drawn of outputs()) {
      ptyHost.receive({ type: 'ack', id: '1', chars: drawn.length });
    }
    ptyHost.receive({ type: 'scrolled', id: '1', top: 10 });
    ptyHost.receive({
      type: 'selected',
      id: '1',
      selection: { start: { x: 0, y: 11 }, end: { x: 7, y: 12 } },
    });
    ptyHost.receive({ type: 'detach', id: '1' });
    ptys.last().print('\r\nmore');
    await clock.fire();
    const screen = await attach(80, 5);
    assert.ok(screen?.type === 'screen');
    assert.deepStrictEqual(
      [screen.top, screen.selection],
      [10, { start: { x: 0, y: 11 }, end: { x: 7, y: 12 } }],
    );
    ptyHost.receive({ type: 'scrolled', id: '1', top: undefined });
    ptyHost.receive({ type: 'selected', id: '1', selection: undefined });
    const end = await attach(80, 5);
    assert.ok(end?.type === 'screen');
    assert.deepStrictEqual(['top' in end, 'selection' in end], [false, false]);
  });

  test('keeps the line a page was scrolled back to and the text it selected where the page drew them, though the shell printed more the page had not drawn yet once the history was full, as each line the copy of the screen took past the page dropped one from the top, and the place came back that many lines away', async () => {
    const { ptyHost, ptys, clock, events, start, attach } = host();
    start(80, 5);
    const screen = await attach(80, 5);
    assert.ok(screen?.type === 'screen');
    const page = new Terminal({
      cols: 80,
      rows: 5,
      scrollback: 1000,
      allowProposedApi: true,
    });
    const drawn = (data: string) =>
      new Promise<void>((resolve) => page.write(data, resolve));
    await drawn(screen.data);
    const printed = (from: number, count: number) =>
      ptys
        .last()
        .print(
          Array.from(
            { length: count },
            (_, index) => `\r\nline ${from + index}`,
          ).join(''),
        );
    const outputs = () =>
      events.flatMap((event) => (event.type === 'output' ? [event.data] : []));
    printed(0, 1100);
    await clock.fire();
    const [first] = outputs();
    assert.ok(first !== undefined);
    await drawn(first);
    ptyHost.receive({ type: 'ack', id: '1', chars: first.length });
    printed(1100, 300);
    await clock.fire();
    assert.strictEqual(outputs().length, 2);
    const read = textAt(page, 500);
    const selected = [textAt(page, 600), textAt(page, 601)];
    ptyHost.receive({ type: 'scrolled', id: '1', top: 500 });
    ptyHost.receive({
      type: 'selected',
      id: '1',
      selection: { start: { x: 0, y: 600 }, end: { x: 8, y: 601 } },
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    ptyHost.receive({ type: 'detach', id: '1' });
    const back = await attach(80, 5);
    assert.ok(back?.type === 'screen' && back.top !== undefined);
    const shown = new Terminal({
      cols: 80,
      rows: 5,
      scrollback: 1000,
      allowProposedApi: true,
    });
    await new Promise<void>((resolve) => shown.write(back.data, resolve));
    assert.strictEqual(textAt(shown, back.top), read);
    assert.deepStrictEqual(
      [
        textAt(shown, back.selection?.start.y ?? -1),
        textAt(shown, back.selection?.end.y ?? -1),
      ],
      selected,
    );
    page.dispose();
    shown.dispose();
  });

  test('pauses the shell once the page falls behind by more than the high watermark, and resumes it once the page catches up below the low one', async () => {
    const { ptyHost, ptys, clock, start, attach } = host({
      highWatermark: 10,
      lowWatermark: 4,
    });
    start();
    await attach();
    const pty = ptys.last();
    pty.print('1234567890');
    await clock.fire();
    assert.strictEqual(pty.paused, false);
    pty.print('1');
    await clock.fire();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.strictEqual(pty.paused, true);
    ptyHost.receive({ type: 'ack', id: '1', chars: 6 });
    assert.strictEqual(pty.paused, true);
    ptyHost.receive({ type: 'ack', id: '1', chars: 2 });
    assert.strictEqual(pty.paused, false);
  });

  test('pauses the shell while its copy of the screen falls behind, even with no page attached, and resumes it once the copy catches up', async () => {
    const { ptys, clock, start } = host({ highWatermark: 10, lowWatermark: 4 });
    start();
    const pty = ptys.last();
    pty.print('12345678901');
    await clock.fire();
    assert.strictEqual(pty.paused, true);
    await until(() => !pty.paused);
  });

  test('starts afresh the count of what a page has not drawn once the page attaches again, as a page reloaded while behind left the shell paused for good', async () => {
    const { ptys, clock, start, attach } = host({
      highWatermark: 10,
      lowWatermark: 4,
    });
    start();
    await attach();
    const pty = ptys.last();
    pty.print('12345678901');
    await clock.fire();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.strictEqual(pty.paused, true);
    await attach();
    await until(() => !pty.paused);
  });

  test('stops waiting for a page that detaches, so a terminal in a hidden tab never stalls its shell', async () => {
    const { ptyHost, ptys, clock, start, attach } = host({
      highWatermark: 10,
      lowWatermark: 4,
    });
    start();
    await attach();
    const pty = ptys.last();
    pty.print('12345678901');
    await clock.fire();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.strictEqual(pty.paused, true);
    ptyHost.receive({ type: 'detach', id: '1' });
    await until(() => !pty.paused);
  });

  test('writes what a page types to the shell, and resizes the shell and its screen copy only when the size changes', async () => {
    const { ptyHost, ptys, start, attach } = host();
    start();
    ptyHost.receive({ type: 'input', id: '1', data: 'ls\r' });
    ptyHost.receive({ type: 'resize', id: '1', columns: 80, rows: 24 });
    ptyHost.receive({ type: 'resize', id: '1', columns: 120, rows: 40 });
    await attach(120, 40);
    assert.deepStrictEqual(ptys.last().written, ['ls\r']);
    assert.deepStrictEqual(ptys.last().sizes, [[120, 40]]);
  });

  test('sends a narrower page the whole prompt on Windows, wrapped, its cursor after the text typed, as its shell draws neither again', async () => {
    const typed = 'files> echo one two';
    const { ptys, start, attach } = host(
      {},
      { backend: 'conpty', buildNumber: 26200 },
    );
    start(30, 5);
    ptys.last().print(typed);
    await attach(30, 5);
    const screen = await attach(12, 5);
    assert.ok(screen?.type === 'screen');
    const page = new Terminal({ cols: 12, rows: 5, allowProposedApi: true });
    await new Promise<void>((resolve) => page.write(screen.data, resolve));
    const { cursorX, cursorY } = page.buffer.active;
    assert.deepStrictEqual(
      [textAt(page, 0), textAt(page, 1), cursorX, cursorY],
      [typed.slice(0, 12), typed.slice(12), typed.length - 12, 1],
    );
    page.dispose();
  });

  test('frees a shell that exited on its own once its last output is told, as ConPTY keeps its console and the reader of its output until it is killed, but signals none on other systems, where its process id may belong to another process by then', async () => {
    for (const windowsPty of [
      { backend: 'conpty', buildNumber: 26100 } as const,
      undefined,
    ]) {
      const { ptys, clock, start, attach } = host({}, windowsPty);
      start();
      await attach();
      ptys.last().exit(0);
      assert.strictEqual(ptys.last().killed, false);
      await clock.fire();
      assert.strictEqual(ptys.last().killed, windowsPty !== undefined);
      assert.strictEqual(ptys.last().closed, windowsPty === undefined);
    }
  });

  test('frees a shell that exited on its own when its tab closes, the host is disposed or a new shell starts before its exit is told, but signals none on other systems', async () => {
    for (const windowsPty of [
      { backend: 'conpty', buildNumber: 26100 } as const,
      undefined,
    ]) {
      for (const close of [
        (ptyHost: PtyHost) => ptyHost.receive({ type: 'kill', id: '1' }),
        (ptyHost: PtyHost) => ptyHost.receive({ type: 'dispose' }),
        (ptyHost: PtyHost) => ptyHost.dispose(),
        (ptyHost: PtyHost) =>
          ptyHost.receive({
            type: 'spawn',
            id: '1',
            launch,
            columns: 80,
            rows: 24,
            scrollback: 1000,
          }),
      ]) {
        const { ptyHost, ptys, clock, start, attach } = host({}, windowsPty);
        start();
        await attach();
        const [exited] = ptys.spawned;
        exited.exit(0);
        close(ptyHost);
        assert.strictEqual(exited.killed, windowsPty !== undefined);
        assert.strictEqual(exited.closed, windowsPty === undefined);
        assert.deepStrictEqual(
          clock
            .waiting()
            .filter((entry) => entry.ms === flowLimits.exitMilliseconds),
          [],
        );
      }
    }
  });

  test('goes on when a shell that is exiting refuses to be resized, as one process carries every shell', async () => {
    const { ptyHost, ptys, start, attach } = host();
    start();
    await attach();
    ptys.last().resize = () => {
      throw new Error('Cannot resize a pty that has already exited');
    };
    assert.doesNotThrow(() =>
      ptyHost.receive({ type: 'resize', id: '1', columns: 100, rows: 30 }),
    );
  });

  test('tells of an exit a while after it, so the last output comes first, with a line giving the exit code', async () => {
    const { ptys, clock, events, start, attach, outputs } = host();
    start();
    await attach();
    ptys.last().exit(3);
    assert.deepStrictEqual(
      clock.waiting().map((entry) => entry.ms),
      [flowLimits.exitMilliseconds],
    );
    ptys.last().print('last words');
    await clock.fire();
    assert.deepStrictEqual(outputs(), [
      `last words\r\n${strings.terminal.exited(3)}\r\n`,
    ]);
    assert.deepStrictEqual(events.at(-1), { type: 'exited', id: '1' });
    const screen = await attach();
    assert.ok(screen?.type === 'screen' && screen.exited);
  });

  test('starts the shell again once it has exited, on a clean screen with what the old one printed scrolled into the scrollback, as a new ConPTY paints from the top, and leaves a running one be', async () => {
    const { ptyHost, ptys, clock, start, attach, outputs } = host();
    start(80, 3);
    await attach(80, 3);
    ptys.last().print('first shell');
    start();
    assert.strictEqual(ptys.spawned.length, 1);
    ptys.last().exit(0);
    await clock.fire();
    ptyHost.receive({
      type: 'spawn',
      id: '1',
      launch,
      columns: 80,
      rows: 3,
      scrollback: 1000,
    });
    await clock.fire();
    assert.strictEqual(ptys.spawned.length, 2);
    assert.ok(outputs().at(-1)?.endsWith('\x1b[3;1H\r\n\r\n\r\n\x1b[H'));
    const screen = await attach(80, 3);
    assert.ok(
      screen?.type === 'screen' &&
        screen.data.includes('first shell') &&
        !screen.exited,
    );
  });

  test('answers where the cursor is when the shell asks while no page is attached, leaving the asking to the page attached, as PowerShell on Linux and macOS waits for the answer until a key is pressed once it has had one', async () => {
    const { ptyHost, ptys, clock, start, attach } = host();
    start();
    ptys.last().print('ab\x1b[6n');
    await clock.fire();
    await until(() => ptys.last().written.includes('\x1b[1;3R'));
    await attach();
    ptys.last().print('c\x1b[6n');
    await clock.fire();
    ptyHost.receive({ type: 'detach', id: '1' });
    ptys.last().print('d\x1b[6n');
    await clock.fire();
    await until(() => ptys.last().written.includes('\x1b[1;5R'));
    assert.deepStrictEqual(ptys.last().written, ['\x1b[1;3R', '\x1b[1;5R']);
  });

  test('answers what the page was not sent, though the page attaches before the copy of the screen reads it', async () => {
    const { ptyHost, ptys, clock, start } = host();
    start();
    ptys.last().print('ab\x1b[6n');
    await clock.fire();
    ptyHost.receive({
      type: 'attach',
      id: '1',
      columns: 80,
      rows: 24,
      scrollback: 1000,
    });
    await until(() => ptys.last().written.includes('\x1b[1;3R'));
  });

  test('answers what the shell printed last while a page attaches again, sending it in the screen rather than as output, as the page attaching drops the output before its screen', async () => {
    const { ptys, start, attach, outputs } = host();
    start();
    await attach();
    ptys.last().print('ab\x1b[6n');
    const screen = await attach();
    await until(() => ptys.last().written.includes('\x1b[1;3R'));
    assert.ok(screen?.type === 'screen' && screen.data.includes('ab'));
    assert.deepStrictEqual(outputs(), []);
  });

  test('tells the folder the shell reports at each prompt, the same one again too, as that tells a command ran there, as Windows Terminal or a file URL has it, with no page attached too', async () => {
    const { ptys, clock, start, folders } = host();
    start();
    ptys.last().print('\x1b]9;9;/home/me\x07$ ');
    await clock.fire();
    await until(() => folders().length === 1);
    ptys
      .last()
      .print(
        '\x1b]9;9;/home/me\x07$ \x1b]9;4;1;50\x07\x1b]9;9;work\x07\x1b]7;file://box/home/me/work\x1b\\$ ',
      );
    await clock.fire();
    await until(() => folders().length === 3);
    assert.deepStrictEqual(folders(), [
      '/home/me',
      '/home/me',
      '/home/me/work',
    ]);
  });

  test('tells a folder on a share only on the server the shell started on, as a program could print one on a host of its own, which Windows would sign in to once its folder was looked at', async () => {
    const reports = [
      '\x1b]9;9;\\\\evil.example\\share\x07',
      '\x1b]7;file:////evil.example/share\x1b\\',
      '\x1b]7;file://box//evil.example/share\x1b\\',
      '\x1b]9;9;\\\\FILESERVER\\other\x07',
      '\x1b]9;9;C:\\work\x07',
    ].join('');
    for (const [cwd, told] of [
      ['C:\\Users\\me', ['C:\\work']],
      ['\\\\fileserver\\team', ['\\\\FILESERVER\\other\\', 'C:\\work']],
    ] as const) {
      const { ptyHost, ptys, clock, folders } = host(
        {},
        { backend: 'conpty', buildNumber: 26100 },
      );
      ptyHost.receive({
        type: 'spawn',
        id: '1',
        launch: { ...launch, cwd },
        columns: 80,
        rows: 24,
        scrollback: 1000,
      });
      ptys.last().print(reports);
      await clock.fire();
      await until(() => folders().includes('C:\\work'));
      assert.deepStrictEqual(folders(), told, cwd);
    }
  });

  test('tells why a shell could not start, as an exit', async () => {
    const events: HostEvent[] = [];
    const clock = fakeTimer();
    const ptyHost = new PtyHost(
      () => {
        throw new Error('File not found: nosh.');
      },
      (event) => events.push(event),
      flowLimits,
      clock.timer,
    );
    ptyHost.receive({
      type: 'spawn',
      id: '1',
      launch: { ...launch, file: 'nosh' },
      columns: 80,
      rows: 24,
      scrollback: 1000,
    });
    ptyHost.receive({
      type: 'attach',
      id: '1',
      columns: 80,
      rows: 24,
      scrollback: 1000,
    });
    await until(() => events.some((event) => event.type === 'screen'));
    const screen = events.find((event) => event.type === 'screen');
    assert.ok(
      screen?.type === 'screen' &&
        screen.exited &&
        screen.data.includes("Couldn't start nosh. File not found: nosh."),
      JSON.stringify(screen),
    );
  });

  test('kills the shell and forgets it, so later messages about it do nothing', async () => {
    const { ptyHost, ptys, events, start } = host();
    start();
    ptyHost.receive({ type: 'kill', id: '1' });
    ptyHost.receive({
      type: 'attach',
      id: '1',
      columns: 80,
      rows: 24,
      scrollback: 1000,
    });
    ptyHost.receive({ type: 'input', id: '1', data: 'x' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.strictEqual(ptys.last().killed, true);
    assert.deepStrictEqual(ptys.last().written, []);
    assert.deepStrictEqual(events, []);
  });

  test('kills every shell when it is disposed', () => {
    const { ptyHost, ptys } = host();
    for (const id of ['1', '2']) {
      ptyHost.receive({
        type: 'spawn',
        id,
        launch,
        columns: 80,
        rows: 24,
        scrollback: 1000,
      });
    }
    ptyHost.dispose();
    assert.deepStrictEqual(
      ptys.spawned.map((pty) => pty.killed),
      [true, true],
    );
  });

  test('starts a new shell on the normal screen with none of the modes the last program left on, as one that died inside vim left no scrollback and reported the mouse to the prompt', async () => {
    const { ptys, clock, start, attach } = host();
    start(20, 4);
    await attach(20, 4);
    ptys
      .last()
      .print(
        '\x1b[?1049h\x1b[?1002h\x1b[?1006h\x1b[?2004h\x1b[?1004h\x1b[?1h\x1b[?25l\x1b[2;3r\x1b]11;#ff0000\x1b\\',
      );
    ptys.last().exit(1);
    await clock.fire();
    start(20, 4);
    ptys
      .last()
      .print(Array.from({ length: 9 }, (_, row) => `row ${row}`).join('\r\n'));
    await clock.fire();
    const screen = await attach(20, 4);
    assert.ok(screen?.type === 'screen');
    const shown = new Terminal({
      cols: 20,
      rows: 4,
      scrollback: 1000,
      allowProposedApi: true,
    });
    await new Promise<void>((resolve) => shown.write(screen.data, resolve));
    assert.strictEqual(shown.buffer.active.type, 'normal');
    assert.ok(shown.buffer.active.baseY > 4);
    assert.deepStrictEqual(
      [
        shown.modes.mouseTrackingMode,
        shown.modes.bracketedPasteMode,
        shown.modes.sendFocusMode,
        shown.modes.applicationCursorKeysMode,
      ],
      ['none', false, false, false],
    );
    for (const left of ['\x1b[?25l', '\x1b[?1006h', '#ff0000', '\x1b[2;3r']) {
      assert.ok(!screen.data.includes(left), JSON.stringify(left));
    }
    shown.dispose();
  });

  test('writes the bytes a mouse report is made of as they are, as one past column 95 is no text', () => {
    const { ptyHost, ptys, start } = host();
    const written: unknown[] = [];
    start();
    ptys.last().write = (data) => written.push(data);
    ptyHost.receive({ type: 'inputBytes', id: '1', data: '\x1b[M \xff!' });
    assert.deepStrictEqual(written, [
      Buffer.from([0x1b, 0x5b, 0x4d, 0x20, 0xff, 0x21]),
    ]);
  });

  test('pauses the shell when held output exceeds the high watermark during attach, and chunks large held output by batchChars without splitting surrogate pairs', async () => {
    const { ptyHost, ptys, events, start, outputs } = host({
      highWatermark: 10,
      lowWatermark: 4,
      batchChars: 5,
    });
    start();
    const pty = ptys.last();
    ptyHost.receive({
      type: 'attach',
      id: '1',
      columns: 80,
      rows: 24,
      scrollback: 1000,
    });
    pty.print('abcd😀efghij');
    assert.strictEqual(pty.paused, true);
    await until(() => events.some((event) => event.type === 'output'));
    assert.deepStrictEqual(outputs(), ['abcd', '😀efg', 'hij']);
  });

  test('echoes an attach token on the resulting screen and output events', async () => {
    const { ptyHost, ptys, clock, events, start } = host();
    start();
    ptyHost.receive({
      type: 'attach',
      id: '1',
      columns: 80,
      rows: 24,
      scrollback: 1000,
      attachment: 7,
    });
    await until(() => events.some((event) => event.type === 'screen'));
    ptys.last().print('live');
    await clock.fire();
    assert.strictEqual(
      events.find((event) => event.type === 'screen')?.attachment,
      7,
    );
    assert.strictEqual(
      events.find((event) => event.type === 'output')?.attachment,
      7,
    );
  });

  test('clamps over-acked character counts to zero once undrawn output drains so later output is not prematurely marked drawn', async () => {
    const { ptyHost, ptys, clock, start, attach, outputs, folders } = host();
    start(80, 5);
    await attach(80, 5);
    ptys.last().print('first');
    await clock.fire();
    assert.deepStrictEqual(outputs(), ['first']);
    ptyHost.receive({ type: 'ack', id: '1', chars: 500 });
    const nextChunk = '\x1b]9;9;/next\x07';
    ptys.last().print(nextChunk);
    await clock.fire();
    ptyHost.receive({ type: 'ack', id: '1', chars: 1 });
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepStrictEqual(folders(), []);
    ptyHost.receive({ type: 'ack', id: '1', chars: nextChunk.length - 1 });
    await until(() => folders().length === 1);
    assert.deepStrictEqual(folders(), ['/next']);
  });

  test('orders mirror resize after queued writes so pre-resize scroll regions do not survive attach resize, and flushes held output on overlapping attach', async () => {
    const { ptyHost, ptys, clock, events, start, attach } = host();
    start(80, 24);
    ptys.last().print('\x1b[2;8rhello');
    await clock.fire();
    const screen = await attach(80, 10);
    assert.ok(screen?.type === 'screen');
    assert.strictEqual(
      new RegExp(`${String.fromCharCode(0x1b)}\\[\\d+;\\d+r`).test(screen.data),
      false,
    );

    ptyHost.receive({
      type: 'attach',
      id: '1',
      columns: 80,
      rows: 10,
      scrollback: 1000,
    });
    ptys.last().print('between-attaches');
    const secondBefore = events.length;
    ptyHost.receive({
      type: 'attach',
      id: '1',
      columns: 80,
      rows: 10,
      scrollback: 1000,
    });
    await until(() =>
      events.slice(secondBefore).some((event) => event.type === 'screen'),
    );
    const secondScreen = events
      .slice(secondBefore)
      .find((event) => event.type === 'screen');
    assert.ok(
      secondScreen?.type === 'screen' &&
        secondScreen.data.includes('between-attaches'),
    );
  });
});
