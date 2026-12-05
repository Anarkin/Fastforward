import { messageOf } from '../lib/shared/errors';
import { strings } from '../lib/shared/strings';

export type Raised = 'raised' | 'no pthread' | 'refused';

export interface ProcessThreads {
  list(): readonly unknown[];
  raise(thread: unknown): Raised;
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
      const outcomes = all.map((thread) => ofApp.raise(thread));
      const counted = (outcome: Raised) =>
        outcomes.filter((each) => each === outcome).length;
      say(
        strings.log.threadsRaised(
          counted('raised'),
          all.length,
          counted('no pthread'),
        ),
      );
    } catch (error) {
      say(strings.log.raisingThreadsFailed(messageOf(error)));
    }
  });
}
