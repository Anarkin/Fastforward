import type { Log } from '../lib/main/log';
import type { Timer } from '../lib/main/timer';
import type { UserSettings } from '../shell/main/userSettings';
import { macNudge } from '../tools/awake/main/mac';
import { AwakeTool, type PowerEvents } from '../tools/awake/main/tool';
import { windowsNudge } from '../tools/awake/main/windows';

interface PowerMonitor {
  on(event: string, listener: () => void): unknown;
  off(event: string, listener: () => void): unknown;
}

export function powerEventsOf(
  monitor: PowerMonitor,
  platform: NodeJS.Platform = process.platform,
): PowerEvents {
  const heard = (event: string) => (listener: () => void) => {
    monitor.on(event, listener);
    return () => void monitor.off(event, listener);
  };
  return {
    onSuspend: heard('suspend'),
    onResume: heard('resume'),
    onLock: heard('lock-screen'),
    onUnlock: heard('unlock-screen'),
    ...(platform === 'darwin' && {
      onResign: heard('user-did-resign-active'),
      onBecomeActive: heard('user-did-become-active'),
    }),
  };
}

export interface AwakeSystem {
  readonly idleSeconds: () => number;
  readonly isLocked?: () => boolean;
  readonly power: PowerEvents;
  readonly isTrustedAccessibilityClient: (prompt: boolean) => boolean;
}

function defaultNudgeFor(
  platform: NodeJS.Platform,
): (() => Promise<boolean>) | undefined {
  if (platform === 'win32') {
    return windowsNudge();
  }
  if (platform === 'darwin') {
    return macNudge();
  }
  return undefined;
}

export function awakeToolOf({
  log,
  userSettings,
  system,
  platform = process.platform,
  nudgeFor = defaultNudgeFor,
  timer,
}: {
  readonly log: Log;
  readonly userSettings: UserSettings;
  readonly system: AwakeSystem;
  readonly platform?: NodeJS.Platform;
  readonly nudgeFor?: (
    platform: NodeJS.Platform,
  ) => (() => Promise<boolean>) | undefined;
  readonly timer?: Timer;
}): AwakeTool {
  const supported = platform === 'win32' || platform === 'darwin';
  const { isLocked } = system;
  return new AwakeTool({
    enabled: () => userSettings.settings.tools.awake.enabled,
    idleSeconds: () => system.idleSeconds(),
    ...(isLocked !== undefined && { isLocked: () => isLocked() }),
    nudge: supported ? nudgeFor(platform) : undefined,
    ...(platform === 'darwin' && {
      hasPermission: () => system.isTrustedAccessibilityClient(false),
      requestPermission: () => system.isTrustedAccessibilityClient(true),
    }),
    power: system.power,
    log,
    ...(timer !== undefined && { timer }),
  });
}
