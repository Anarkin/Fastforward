import { utilityProcess } from 'electron';
import type { Log } from '../../../shell/main/log';
import { brand } from '../../../lib/shared/brand';
import { strings } from '../../../lib/shared/strings';
import { utilityLifecycle } from '../../../lib/main/utilityDispose';
import type { TransferEvent } from './transferProtocol';
import type { ConnectTransfer } from './transfers';

export function transferProcess(modulePath: string, log: Log): ConnectTransfer {
  return (listener) => {
    const child = utilityProcess.fork(modulePath, [], {
      serviceName: `${brand.name} Copying`,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    const life = utilityLifecycle(child, { type: 'dispose' }, (code) =>
      listener.stopped(code),
    );
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (text: string) => {
      for (const line of text.split(/\r?\n/).filter(Boolean)) {
        log.error(strings.log.transferHost(line));
      }
    });
    child.on('message', (event: TransferEvent) => {
      if (!life.isDisposed()) {
        listener.event(event);
      }
    });
    return {
      send: (command) => {
        child.postMessage(command);
      },
      ended: life.ended,
      dispose: life.dispose,
    };
  };
}
