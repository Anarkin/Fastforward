import type { HostCommand, HostEvent } from './hostProtocol';
import type { Log } from '../../../lib/main/log';
import { strings } from '../../../lib/shared/strings';

export interface HostConnection {
  send(command: HostCommand): void;
  dispose(): void;
  readonly ended?: Promise<void>;
}

export interface HostListener {
  event(event: HostEvent): void;
  stopped(code: number): void;
}

export type ConnectHost = (listener: HostListener) => HostConnection;

export class HostLink {
  private host: HostConnection | undefined;
  private quitting = false;
  private stopping: Promise<void> = Promise.resolve();
  readonly queued = new Map<string, Promise<void>>();

  constructor(
    private readonly connect: ConnectHost,
    private readonly log: Log,
    private readonly listener: HostListener,
  ) {}

  quit(): void {
    if (this.quitting) {
      return;
    }
    this.quitting = true;
    const host = this.host;
    this.host = undefined;
    host?.dispose();
    this.stopping = (host?.ended ?? Promise.resolve()).catch(() => undefined);
  }

  quitEnded(): Promise<void> {
    return this.stopping;
  }

  send(command: HostCommand, starting = true): void {
    if (this.quitting) {
      return;
    }
    if ('id' in command && this.queued.has(command.id)) {
      this.sendWhen(command.id, Promise.resolve(), () => command, starting);
    } else if (starting) {
      this.connected().send(command);
    } else {
      this.host?.send(command);
    }
  }

  sendWhen<T>(
    tab: string,
    ready: Promise<T>,
    command: (value: T) => HostCommand | undefined,
    starting = true,
  ): void {
    const queued = Promise.all([this.queued.get(tab), ready])
      .then(([, value]) => {
        const sent = command(value);
        if (sent !== undefined && !this.quitting) {
          if (starting) {
            this.connected().send(sent);
          } else {
            this.host?.send(sent);
          }
        }
      })
      .catch((error: unknown) => {
        this.log.error(error);
      });
    this.queued.set(tab, queued);
    void queued.then(() => {
      if (this.queued.get(tab) === queued) {
        this.queued.delete(tab);
      }
    });
  }

  private connected(): HostConnection {
    this.host ??= this.connect({
      event: (event) => this.listener.event(event),
      stopped: (code) => this.stopped(code),
    });
    return this.host;
  }

  private stopped(code: number): void {
    if (this.quitting) {
      return;
    }
    this.log.error(strings.log.terminalHostStopped(code));
    this.host = undefined;
    this.listener.stopped(code);
  }
}
