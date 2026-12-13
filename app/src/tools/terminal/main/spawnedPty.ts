import { propertyOf } from '../../../lib/shared/objects';
import type { Pty, SpawnPty } from './sessions';

function call(owner: unknown, name: string, ...values: unknown[]): void {
  const method = propertyOf(owner, name);
  if (typeof method === 'function') {
    Reflect.apply(method, owner, values);
  }
}

function lastingOnWindows(pty: Pty): Pty {
  const agent = propertyOf(pty, '_agent');
  call(propertyOf(agent, 'inSocket'), 'on', 'error', () => undefined);
  let exited = false;
  pty.onExit(() => {
    exited = true;
  });
  return {
    onData: (listener) => pty.onData(listener),
    onExit: (listener) => pty.onExit(listener),
    write: (data) => pty.write(data),
    resize: (columns, rows) => pty.resize(columns, rows),
    pause: () => pty.pause(),
    resume: () => pty.resume(),
    kill: () => {
      try {
        pty.kill();
      } finally {
        if (exited) {
          call(propertyOf(agent, '_conoutSocketWorker'), 'dispose');
        }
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
    return windows ? lastingOnWindows(pty) : pty;
  };
