import { propertyOf } from '../../../lib/shared/objects';
import type { Pty, SpawnPty } from './sessions';

function call(owner: unknown, name: string, ...values: unknown[]): void {
  const method = propertyOf(owner, name);
  if (typeof method === 'function') {
    Reflect.apply(method, owner, values);
  }
}

function signalProcessGroup(pid: number): void {
  try {
    process.kill(-pid, 'SIGHUP');
    return;
  } catch {
    try {
      process.kill(pid, 'SIGHUP');
    } catch {
      return;
    }
  }
}

function lastingOnWindows(pty: Pty): Pty {
  const agent = propertyOf(pty, '_agent');
  call(propertyOf(agent, 'inSocket'), 'on', 'error', () => undefined);
  let guardedOutSocket: unknown;
  const guardOutSocket = () => {
    const outSocket = propertyOf(agent, 'outSocket');
    if (outSocket !== undefined && outSocket !== guardedOutSocket) {
      guardedOutSocket = outSocket;
      call(outSocket, 'on', 'error', () => undefined);
    }
    return outSocket;
  };
  guardOutSocket();
  return {
    onData: (listener) => pty.onData(listener),
    onExit: (listener) => pty.onExit(listener),
    write: (data) => pty.write(data),
    resize: (columns, rows) => {
      const deferreds = propertyOf(pty, '_deferreds');
      const before = Array.isArray(deferreds) ? deferreds.length : 0;
      pty.resize(columns, rows);
      if (Array.isArray(deferreds) && deferreds.length > before) {
        for (let i = before; i < deferreds.length; i += 1) {
          const entry: unknown = deferreds[i];
          const run = propertyOf(entry, 'run');
          if (typeof run === 'function') {
            deferreds[i] = {
              run: () => {
                if (propertyOf(agent, '_exitCode') !== undefined) {
                  return;
                }
                try {
                  Reflect.apply(run, entry, []);
                } catch {
                  return;
                }
              },
            };
          }
        }
      }
    },
    pause: () => pty.pause(),
    resume: () => pty.resume(),
    kill: () => {
      const outSocket = guardOutSocket();
      try {
        const deferreds = propertyOf(pty, '_deferreds');
        if (Array.isArray(deferreds)) {
          deferreds.length = 0;
        }
        if (typeof propertyOf(agent, 'kill') === 'function') {
          call(pty, '_close');
          call(agent, 'kill');
        } else {
          pty.kill();
        }
      } finally {
        call(propertyOf(agent, '_conoutSocketWorker'), 'dispose');
        call(outSocket, 'destroy');
      }
    },
  };
}

function lastingOnUnix(pty: Pty): Pty {
  let exited = false;
  pty.onExit(() => {
    exited = true;
  });
  const close = () => {
    call(pty, '_close');
    call(propertyOf(pty, '_socket'), 'destroy');
    call(propertyOf(pty, '_writeStream'), 'dispose');
  };
  return {
    onData: (listener) => pty.onData(listener),
    onExit: (listener) => pty.onExit(listener),
    write: (data) => pty.write(data),
    resize: (columns, rows) => pty.resize(columns, rows),
    pause: () => pty.pause(),
    resume: () => pty.resume(),
    close,
    kill: () => {
      close();
      if (exited) {
        return;
      }
      const pid = propertyOf(pty, 'pid');
      if (typeof pid === 'number' && Number.isInteger(pid) && pid > 0) {
        signalProcessGroup(pid);
      } else {
        pty.kill();
      }
    },
  };
}

type Spawn = (
  file: string,
  args: string[],
  options: {
    readonly name: string;
    readonly cols: number;
    readonly rows: number;
    readonly cwd: string;
    readonly env: Record<string, string>;
    readonly useConptyDll: boolean;
  },
) => Pty;

export const spawnedWith =
  (spawn: Spawn): SpawnPty =>
  (launch, columns, rows) => {
    const windows = process.platform === 'win32';
    const pty = spawn(launch.file, [...launch.args], {
      name: 'xterm-256color',
      cols: columns,
      rows,
      cwd: launch.cwd,
      env: { ...launch.env },
      useConptyDll: windows,
    });
    return windows ? lastingOnWindows(pty) : lastingOnUnix(pty);
  };
