import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { strings } from '../../../../../lib/shared/strings';
import { plainOf } from '../../../../../lib/shared/sentences';
import type { Notice } from '../../../../../shell/main/toolContract';
import {
  AwakeTool,
  idleThresholdSeconds,
  pollIntervalMs,
  type PowerEvents,
} from '../../../../../tools/awake/main/tool';
import { recordingLog, takeErrorsLogged } from '../../../../helpers/stub';

function fakeTimers() {
  const scheduled: {
    readonly ms: number;
    readonly run: () => void;
    cancelled: boolean;
  }[] = [];
  const timer = (run: () => void, ms: number) => {
    const entry = { ms, run, cancelled: false };
    scheduled.push(entry);
    return () => {
      entry.cancelled = true;
    };
  };
  const pending = () => scheduled.filter((entry) => !entry.cancelled);
  const fireNext = async () => {
    const next = pending()[0];
    assert.ok(next, 'expected a scheduled timer');
    next.cancelled = true;
    next.run();
    await Promise.resolve();
    await Promise.resolve();
  };
  return { timer, scheduled, pending, fireNext };
}

function fakePower() {
  const listeners: Record<string, Set<() => void>> = {
    suspend: new Set(),
    resume: new Set(),
    lock: new Set(),
    unlock: new Set(),
    resign: new Set(),
    becomeActive: new Set(),
  };
  const listen = (name: keyof typeof listeners) => (listener: () => void) => {
    listeners[name].add(listener);
    return () => {
      listeners[name].delete(listener);
    };
  };
  const power: PowerEvents = {
    onSuspend: listen('suspend'),
    onResume: listen('resume'),
    onLock: listen('lock'),
    onUnlock: listen('unlock'),
    onResign: listen('resign'),
    onBecomeActive: listen('becomeActive'),
  };
  const emit = (name: keyof typeof listeners) => {
    for (const listener of listeners[name]) {
      listener();
    }
  };
  const count = () =>
    Object.values(listeners).reduce((sum, set) => sum + set.size, 0);
  return { power, emit, count };
}

suite('Awake tool', () => {
  test('does not poll or nudge while disabled, and starts and stops on settings reload', async () => {
    let enabled = false;
    let idle = 60;
    let nudges = 0;
    const timers = fakeTimers();
    const power = fakePower();
    const { log } = recordingLog();

    const tool = new AwakeTool({
      enabled: () => enabled,
      idleSeconds: () => idle,
      nudge: () => {
        nudges += 1;
        idle = 0;
        return Promise.resolve(true);
      },
      power: power.power,
      log,
      timer: timers.timer,
    });

    tool.start();
    assert.strictEqual(timers.pending().length, 0);
    assert.strictEqual(nudges, 0);

    enabled = true;
    tool.reloadSettings();
    assert.strictEqual(timers.pending().length, 1);
    assert.strictEqual(timers.pending()[0]?.ms, pollIntervalMs);

    await timers.fireNext();
    assert.strictEqual(nudges, 1);
    assert.strictEqual(timers.pending().length, 1);

    enabled = false;
    tool.reloadSettings();
    assert.strictEqual(timers.pending().length, 0);

    tool.quit();
    assert.strictEqual(power.count(), 0);
  });

  test('does nothing on unsupported platforms where no nudge backend exists', () => {
    const timers = fakeTimers();
    const power = fakePower();
    const { log } = recordingLog();
    const notices: Notice[] = [];

    const tool = new AwakeTool({
      enabled: () => true,
      idleSeconds: () => 999,
      nudge: undefined,
      hasPermission: () => false,
      requestPermission: () => false,
      power: power.power,
      log,
      timer: timers.timer,
    });
    tool.attach({ notice: (notice) => notices.push(notice) });

    tool.start();
    tool.reloadSettings();
    tool.quit();

    assert.strictEqual(timers.scheduled.length, 0);
    assert.strictEqual(power.count(), 0);
    assert.deepStrictEqual(notices, []);
  });

  test('nudges only once idle time reaches the threshold and skips ticks while active', async () => {
    let idle = 0;
    let nudges = 0;
    const timers = fakeTimers();
    const { log } = recordingLog();

    const tool = new AwakeTool({
      enabled: () => true,
      idleSeconds: () => idle,
      nudge: () => {
        nudges += 1;
        idle = 0;
        return Promise.resolve(true);
      },
      log,
      timer: timers.timer,
    });
    tool.start();

    idle = idleThresholdSeconds - 1;
    await timers.fireNext();
    assert.strictEqual(nudges, 0);

    idle = idleThresholdSeconds;
    await timers.fireNext();
    assert.strictEqual(nudges, 1);

    idle = 5;
    await timers.fireNext();
    assert.strictEqual(nudges, 1);

    idle = idleThresholdSeconds + 2;
    await timers.fireNext();
    assert.strictEqual(nudges, 2);

    tool.quit();
  });

  test('does not schedule another tick while an async nudge is in flight or after quit', async () => {
    const pendingNudge = Promise.withResolvers<boolean>();
    const timers = fakeTimers();
    const { log } = recordingLog();

    const tool = new AwakeTool({
      enabled: () => true,
      idleSeconds: () => idleThresholdSeconds,
      nudge: () => pendingNudge.promise,
      log,
      timer: timers.timer,
    });
    tool.start();
    await timers.fireNext();
    assert.strictEqual(timers.pending().length, 0);

    tool.reloadSettings();
    assert.strictEqual(timers.pending().length, 0);

    tool.quit();
    pendingNudge.resolve(true);
    await Promise.resolve();
    await Promise.resolve();
    assert.strictEqual(timers.pending().length, 0);
  });

  test('pauses on lock and suspend and resumes only once both unlocked and resumed', async () => {
    const timers = fakeTimers();
    const power = fakePower();
    const { log } = recordingLog();

    const tool = new AwakeTool({
      enabled: () => true,
      idleSeconds: () => idleThresholdSeconds,
      nudge: () => Promise.resolve(true),
      power: power.power,
      log,
      timer: timers.timer,
    });
    tool.start();
    assert.strictEqual(timers.pending().length, 1);

    power.emit('lock');
    assert.strictEqual(timers.pending().length, 0);

    power.emit('suspend');
    assert.strictEqual(timers.pending().length, 0);

    power.emit('resume');
    assert.strictEqual(timers.pending().length, 0);

    power.emit('unlock');
    assert.strictEqual(timers.pending().length, 1);

    power.emit('suspend');
    assert.strictEqual(timers.pending().length, 0);

    power.emit('resume');
    assert.strictEqual(timers.pending().length, 1);

    tool.quit();
    assert.strictEqual(power.count(), 0);
  });

  test('logs failed or throwing nudges once per failure streak and resets after recovery or user activity', async () => {
    let idle = idleThresholdSeconds;
    const outcomes: readonly ('false' | 'throw' | 'true')[] = [
      'false',
      'false',
      'true',
      'throw',
      'throw',
      'false',
    ];
    let step = 0;
    const timers = fakeTimers();
    const { log, warn, error } = recordingLog();

    const tool = new AwakeTool({
      enabled: () => true,
      idleSeconds: () => idle,
      nudge: () => {
        const next = outcomes[step++] ?? 'true';
        if (next === 'throw') {
          return Promise.reject(new Error('SendInput boom'));
        }
        return Promise.resolve(next === 'true');
      },
      log,
      timer: timers.timer,
    });
    tool.start();

    await timers.fireNext();
    await timers.fireNext();
    assert.deepStrictEqual(warn, [strings.log.awakeNudgeFailed]);
    assert.deepStrictEqual(error, []);

    await timers.fireNext();
    await timers.fireNext();
    await timers.fireNext();
    assert.strictEqual(warn.length, 1);
    takeErrorsLogged(
      error,
      new RegExp(`^${strings.log.awakeNudgeFailed}$`),
      /^SendInput boom$/,
    );

    idle = 0;
    await timers.fireNext();
    idle = idleThresholdSeconds;
    await timers.fireNext();
    assert.strictEqual(warn.length, 2);

    tool.quit();
  });

  test('ignores stale in-flight nudge failures after lock, suspend, disable/re-enable, or quit', async () => {
    let enabled = true;
    let currentNudge = Promise.withResolvers<boolean>();
    const timers = fakeTimers();
    const power = fakePower();
    const { log, warn, error } = recordingLog();
    let idle = idleThresholdSeconds;

    const tool = new AwakeTool({
      enabled: () => enabled,
      idleSeconds: () => idle,
      nudge: () => currentNudge.promise,
      power: power.power,
      log,
      timer: timers.timer,
    });
    tool.start();

    await timers.fireNext();
    power.emit('lock');
    currentNudge.resolve(false);
    await Promise.resolve();
    await Promise.resolve();
    assert.deepStrictEqual(warn, []);
    assert.deepStrictEqual(error, []);

    currentNudge = Promise.withResolvers<boolean>();
    power.emit('unlock');
    await timers.fireNext();
    power.emit('suspend');
    currentNudge.reject(new Error('suspended boom'));
    await Promise.resolve();
    await Promise.resolve();
    assert.deepStrictEqual(warn, []);
    assert.deepStrictEqual(error, []);

    currentNudge = Promise.withResolvers<boolean>();
    idle = 0;
    power.emit('resume');
    idle = idleThresholdSeconds;
    await timers.fireNext();
    enabled = false;
    tool.reloadSettings();
    enabled = true;
    tool.reloadSettings();
    currentNudge.resolve(false);
    await Promise.resolve();
    await Promise.resolve();
    assert.deepStrictEqual(warn, []);

    currentNudge = Promise.withResolvers<boolean>();
    await timers.fireNext();
    currentNudge.resolve(false);
    await Promise.resolve();
    await Promise.resolve();
    assert.deepStrictEqual(warn, [strings.log.awakeNudgeFailed]);

    currentNudge = Promise.withResolvers<boolean>();
    await timers.fireNext();
    tool.quit();
    currentNudge.reject(new Error('quit boom'));
    await Promise.resolve();
    await Promise.resolve();
    assert.deepStrictEqual(error, []);
  });

  test('prompts and notifies once when macOS Accessibility permission is missing, and resumes automatically once granted', async () => {
    let enabled = true;
    let trusted = false;
    let prompts = 0;
    let nudges = 0;
    const timers = fakeTimers();
    const { log, warn } = recordingLog();
    const notices: Notice[] = [];

    const tool = new AwakeTool({
      enabled: () => enabled,
      idleSeconds: () => idleThresholdSeconds,
      nudge: () => {
        nudges += 1;
        return Promise.resolve(true);
      },
      hasPermission: () => trusted,
      requestPermission: () => {
        prompts += 1;
        return trusted;
      },
      log,
      timer: timers.timer,
    });
    tool.attach({ notice: (notice) => notices.push(notice) });

    tool.start();
    assert.strictEqual(prompts, 1);
    assert.deepStrictEqual(notices, [
      { level: 'error', message: strings.awake.needsAccessibility },
    ]);
    assert.deepStrictEqual(warn, [plainOf(strings.awake.needsAccessibility)]);

    await timers.fireNext();
    assert.strictEqual(nudges, 0);
    assert.strictEqual(prompts, 1);
    assert.strictEqual(notices.length, 1);

    tool.reloadSettings();
    assert.strictEqual(prompts, 1);
    assert.strictEqual(notices.length, 1);

    trusted = true;
    await timers.fireNext();
    assert.strictEqual(nudges, 1);

    trusted = false;
    await timers.fireNext();
    assert.strictEqual(nudges, 1);
    assert.strictEqual(prompts, 1);
    assert.strictEqual(notices.length, 2);

    enabled = false;
    tool.reloadSettings();
    enabled = true;
    tool.reloadSettings();
    assert.strictEqual(prompts, 2);
    assert.strictEqual(notices.length, 3);

    tool.quit();
  });

  test('leaves a computer that woke with nobody there to fall asleep again, until someone uses it', async () => {
    let idle = 0;
    let nudges = 0;
    const timers = fakeTimers();
    const power = fakePower();
    const { log } = recordingLog();
    const tool = new AwakeTool({
      enabled: () => true,
      idleSeconds: () => idle,
      nudge: () => {
        nudges += 1;
        return Promise.resolve(true);
      },
      power: power.power,
      log,
      timer: timers.timer,
    });
    tool.start();

    power.emit('suspend');
    idle = 10_800;
    power.emit('resume');
    for (let tick = 0; tick < 20; tick++) {
      idle += 5;
      await timers.fireNext();
    }
    assert.strictEqual(nudges, 0);

    idle = 2;
    await timers.fireNext();
    assert.strictEqual(nudges, 0);
    idle = idleThresholdSeconds;
    await timers.fireNext();
    assert.strictEqual(nudges, 1);

    power.emit('suspend');
    idle = 1;
    power.emit('resume');
    idle = idleThresholdSeconds + 1;
    await timers.fireNext();
    assert.strictEqual(nudges, 2);
    tool.quit();
  });

  test('does not prompt or nudge while locked at startup, pauses during macOS fast user switching, and clears unattended-wake state on unlock', async () => {
    let locked = true;
    let trusted = false;
    let prompts = 0;
    let idle = 10_800;
    let nudges = 0;
    const timers = fakeTimers();
    const power = fakePower();
    const { log } = recordingLog();
    const tool = new AwakeTool({
      enabled: () => true,
      idleSeconds: () => idle,
      isLocked: () => locked,
      hasPermission: () => trusted,
      requestPermission: () => {
        prompts += 1;
        return trusted;
      },
      nudge: () => {
        nudges += 1;
        return Promise.resolve(true);
      },
      power: power.power,
      log,
      timer: timers.timer,
    });
    tool.start();
    assert.strictEqual(prompts, 0);

    await timers.fireNext();
    assert.strictEqual(nudges, 0);
    assert.strictEqual(prompts, 0);

    locked = false;
    await timers.fireNext();
    assert.strictEqual(prompts, 1);
    assert.strictEqual(nudges, 0);

    await timers.fireNext();
    assert.strictEqual(prompts, 1);
    assert.strictEqual(nudges, 0);

    trusted = true;
    await timers.fireNext();
    assert.strictEqual(nudges, 1);

    power.emit('resign');
    assert.strictEqual(timers.pending().length, 0);
    power.emit('becomeActive');
    assert.strictEqual(timers.pending().length, 1);

    power.emit('suspend');
    power.emit('lock');
    idle = 10_800;
    power.emit('resume');
    power.emit('unlock');
    await timers.fireNext();
    assert.strictEqual(nudges, 2);

    tool.quit();
    assert.strictEqual(power.count(), 0);

    let unlockPrompts = 0;
    let lockedForUnlock = true;
    const unlockPower = fakePower();
    const unlockTimers = fakeTimers();
    const unlockTool = new AwakeTool({
      enabled: () => true,
      idleSeconds: () => idleThresholdSeconds,
      isLocked: () => lockedForUnlock,
      hasPermission: () => false,
      requestPermission: () => {
        unlockPrompts += 1;
        return false;
      },
      nudge: () => Promise.resolve(true),
      power: unlockPower.power,
      log,
      timer: unlockTimers.timer,
    });
    unlockTool.start();
    assert.strictEqual(unlockPrompts, 0);
    lockedForUnlock = false;
    unlockPower.emit('unlock');
    assert.strictEqual(unlockPrompts, 1);
    unlockTool.quit();
  });

  test('passes duringReload to permission notices when enabled during a settings reload', () => {
    let enabled = false;
    const timers = fakeTimers();
    const { log } = recordingLog();
    const received: (readonly [
      Notice,
      { readonly duringReload?: boolean } | undefined,
    ])[] = [];
    const tool = new AwakeTool({
      enabled: () => enabled,
      idleSeconds: () => 0,
      nudge: () => Promise.resolve(true),
      hasPermission: () => false,
      requestPermission: () => false,
      log,
      timer: timers.timer,
    });
    tool.attach({
      notice: (notice, options) => received.push([notice, options]),
    });

    tool.start();
    enabled = true;
    tool.reloadSettings(true);
    assert.strictEqual(received.length, 1);
    assert.deepStrictEqual(received[0]?.[1], { duringReload: true });

    enabled = false;
    tool.reloadSettings(false);
    enabled = true;
    tool.reloadSettings(false);
    assert.strictEqual(received.length, 2);
    assert.strictEqual(received[1]?.[1], undefined);
    tool.quit();
  });
});
