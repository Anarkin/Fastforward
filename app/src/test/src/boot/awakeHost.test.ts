import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { EventEmitter } from 'node:events';
import {
  awakeToolOf,
  powerEventsOf,
  type AwakeSystem,
} from '../../../boot/awakeHost';
import { UserSettings } from '../../../shell/main/userSettings';
import { idleThresholdSeconds } from '../../../tools/awake/main/tool';
import { defaultSettings } from '../../helpers/fixtures';
import { recordingLog } from '../../helpers/stub';

function fakeSystem(trusted = true): {
  readonly system: AwakeSystem;
  readonly promptCalls: boolean[];
  readonly events: Map<string, Set<() => void>>;
} {
  const promptCalls: boolean[] = [];
  const events = new Map<string, Set<() => void>>();
  const listen = (event: string) => (listener: () => void) => {
    const set = events.get(event) ?? new Set();
    set.add(listener);
    events.set(event, set);
    return () => {
      set.delete(listener);
    };
  };
  const system: AwakeSystem = {
    idleSeconds: () => idleThresholdSeconds,
    power: {
      onSuspend: listen('suspend'),
      onResume: listen('resume'),
      onLock: listen('lock-screen'),
      onUnlock: listen('unlock-screen'),
    },
    isTrustedAccessibilityClient: (prompt) => {
      promptCalls.push(prompt);
      return trusted;
    },
  };
  return { system, promptCalls, events };
}

suite('Awake host wiring', () => {
  test('wires platform backends for Windows and macOS and leaves Linux unsupported', async () => {
    const base = defaultSettings();
    const settings = new UserSettings({
      ...base,
      tools: {
        ...base.tools,
        awake: { ...base.tools.awake, enabled: true },
      },
    });
    const { log } = recordingLog();

    const linuxSystem = fakeSystem(false);
    const linuxTool = awakeToolOf({
      log,
      userSettings: settings,
      platform: 'linux',
      system: linuxSystem.system,
      nudgeFor: () => {
        throw new Error('linux should not create a nudge');
      },
    });
    linuxTool.start();
    assert.strictEqual(linuxSystem.events.size, 0);
    assert.deepStrictEqual(linuxSystem.promptCalls, []);
    linuxTool.quit();

    let windowsNudged = 0;
    const windowsTimers: (() => void)[] = [];
    const windowsSystem = fakeSystem(false);
    const windowsTool = awakeToolOf({
      log,
      userSettings: settings,
      platform: 'win32',
      system: windowsSystem.system,
      nudgeFor: (platform) => {
        assert.strictEqual(platform, 'win32');
        return () => {
          windowsNudged += 1;
          return Promise.resolve(true);
        };
      },
      timer: (run) => {
        windowsTimers.push(run);
        return () => {};
      },
    });
    windowsTool.start();
    assert.deepStrictEqual(windowsSystem.promptCalls, []);
    windowsTimers[0]?.();
    await Promise.resolve();
    assert.strictEqual(windowsNudged, 1);
    windowsTool.quit();

    const macSystem = fakeSystem(false);
    const macTool = awakeToolOf({
      log,
      userSettings: settings,
      platform: 'darwin',
      system: macSystem.system,
      nudgeFor: (platform) => {
        assert.strictEqual(platform, 'darwin');
        return () => Promise.resolve(true);
      },
      timer: () => () => {},
    });
    macTool.start();
    assert.deepStrictEqual(macSystem.promptCalls, [false, true]);
    macTool.quit();
  });

  test('hears each power event of the system as itself, and no more once stopped', () => {
    const monitor = new EventEmitter();
    const events = powerEventsOf(monitor);
    const heard: string[] = [];
    const stops = [
      events.onSuspend(() => heard.push('suspend')),
      events.onResume(() => heard.push('resume')),
      events.onLock(() => heard.push('lock-screen')),
      events.onUnlock(() => heard.push('unlock-screen')),
    ];
    const names = ['suspend', 'resume', 'lock-screen', 'unlock-screen'];
    for (const name of names) {
      monitor.emit(name);
    }
    assert.deepStrictEqual(heard, names);
    for (const stop of stops) {
      stop();
    }
    for (const name of names) {
      monitor.emit(name);
    }
    assert.deepStrictEqual(heard, names);
  });

  test('wires macOS fast user switching events only on darwin and forwards initial lock checks', async () => {
    const macMonitor = new EventEmitter();
    const macEvents = powerEventsOf(macMonitor, 'darwin');
    const seen: string[] = [];
    assert.ok(macEvents.onResign);
    assert.ok(macEvents.onBecomeActive);
    const stopResign = macEvents.onResign(() => seen.push('resign'));
    const stopActive = macEvents.onBecomeActive(() => seen.push('active'));
    macMonitor.emit('user-did-resign-active');
    macMonitor.emit('user-did-become-active');
    assert.deepStrictEqual(seen, ['resign', 'active']);
    stopResign();
    stopActive();
    macMonitor.emit('user-did-resign-active');
    assert.deepStrictEqual(seen, ['resign', 'active']);

    const winEvents = powerEventsOf(new EventEmitter(), 'win32');
    assert.strictEqual(winEvents.onResign, undefined);
    assert.strictEqual(winEvents.onBecomeActive, undefined);

    const base = defaultSettings();
    const settings = new UserSettings({
      ...base,
      tools: {
        ...base.tools,
        awake: { ...base.tools.awake, enabled: true },
      },
    });
    const { log } = recordingLog();
    let locked = true;
    let nudged = 0;
    const timers: (() => void)[] = [];
    const host = fakeSystem(true);
    const tool = awakeToolOf({
      log,
      userSettings: settings,
      platform: 'win32',
      system: { ...host.system, isLocked: () => locked },
      nudgeFor: () => () => {
        nudged += 1;
        return Promise.resolve(true);
      },
      timer: (run) => {
        timers.push(run);
        return () => {};
      },
    });
    tool.start();
    timers.shift()?.();
    await Promise.resolve();
    assert.strictEqual(nudged, 0);
    locked = false;
    timers.shift()?.();
    await Promise.resolve();
    assert.strictEqual(nudged, 1);
    tool.quit();
  });
});
