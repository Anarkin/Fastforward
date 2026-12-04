import { spawn } from 'node:child_process';
import type { RunAfterApp } from './quitNetwork';

export function runAfterApp(failed: (error: Error) => void): RunAfterApp {
  return (command, args) => {
    spawn(command, args, { stdio: ['pipe', 'ignore', 'ignore'] }).on(
      'error',
      failed,
    );
  };
}
