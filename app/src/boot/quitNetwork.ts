import { messageOf } from '../lib/shared/errors';
import { strings } from '../lib/shared/strings';

interface QuittingApp {
  on(event: 'quit', listener: () => void): unknown;
}

export type RunAfterApp = (command: string, args: readonly string[]) => void;

const graceSeconds = 1;

export function endNetworkServiceAfterQuit(
  app: QuittingApp,
  appPid: number,
  runAfterApp: RunAfterApp,
  say: (line: string) => void,
): void {
  app.on('quit', () => {
    try {
      runAfterApp('/bin/sh', [
        '-c',
        `read -r _; sleep ${graceSeconds}; exec /usr/bin/pkill -KILL -P ${appPid} -f utility-sub-type=network.mojom.NetworkService`,
      ]);
      say(strings.log.networkServiceEndsAfterApp(graceSeconds));
    } catch (error) {
      say(strings.log.endingNetworkServiceFailed(messageOf(error)));
    }
  });
}
