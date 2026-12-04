import { messageOf } from '../lib/shared/errors';
import { strings } from '../lib/shared/strings';

export interface ProcessThreads {
  list(): readonly unknown[];
  raise(thread: unknown): boolean;
}

interface QuittingApp {
  on(event: 'quit', listener: () => void): unknown;
}

export function raiseThreadsOnQuit(
  app: QuittingApp,
  threads: () => ProcessThreads,
  say: (line: string) => void,
): void {
  app.on('quit', () => {
    try {
      const ofApp = threads();
      const all = ofApp.list();
      const raised = all.filter((thread) => ofApp.raise(thread)).length;
      say(strings.log.threadsRaised(raised, all.length));
    } catch (error) {
      say(strings.log.raisingThreadsFailed(messageOf(error)));
    }
  });
}
