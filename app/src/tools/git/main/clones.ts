import * as os from 'node:os';
import * as path from 'node:path';
import {
  cloneProblem,
  clonableUrl,
  nameProblem,
  type CloneAsk,
  type CloneProgress,
  type CloneView,
} from '../shared/clone';
import type { GitToHost, GitToWebviewOf } from '../shared/protocol';
import type { ToWebviewOf } from '../../../shell/shared/protocol';
import type { Log } from '../../../lib/main/log';
import { strings } from '../../../lib/shared/strings';
import { plainOf, type Sentence } from '../../../lib/shared/sentences';
import {
  cloneRepository,
  cloneTargetProblem,
  cloneUrlProblem,
  cloningFolder,
  placeClone,
  removeClone,
} from './clone';
import { withoutCredentials } from './credentials';
import {
  isAllowedPath,
  isLocalShare,
  shareServerOf,
} from '../../../lib/main/paths';
import { gitErrorText } from '../../../lib/main/errorText';

export type CloneMessage = Extract<
  GitToHost,
  {
    readonly type:
      | 'openClone'
      | 'closeClone'
      | 'chooseCloneFolder'
      | 'checkCloneTarget'
      | 'clone'
      | 'stopClone';
  }
>;

type ClonePost =
  | GitToWebviewOf<'clone' | 'cloneFolder' | 'cloneTarget'>
  | ToWebviewOf<'notice'>;

export interface CloneHost {
  readonly post: (message: ClonePost) => void;
  readonly open: (target: string) => Promise<void>;
  readonly track: (work: Promise<void>) => void;
  readonly chooseFolder: (from: string) => Promise<string | undefined>;
  readonly clipboardText: () => Promise<string>;
  readonly savedFolder: () => string | undefined;
  readonly saveFolder: (folder: string) => void;
}

interface Running {
  readonly ask: CloneAsk;
  readonly target: string;
  readonly stop: AbortController;
  progress: CloneProgress | undefined;
}

type Form = Extract<CloneView, { readonly kind: 'form' }>;

export class Clones {
  private shown = false;
  private openGeneration = 0;
  private readonly trustedShares = new Set<string>();
  private running: Running | undefined;
  private starting = false;
  private form: Form | undefined;

  constructor(
    private readonly log: Log,
    private readonly gitPath: () => string,
    private readonly host: CloneHost,
    private readonly quitting: AbortSignal,
  ) {}

  pageLoaded(): void {
    this.openGeneration++;
    this.shown = false;
  }

  async receive(message: CloneMessage): Promise<void> {
    switch (message.type) {
      case 'openClone': {
        const opening = ++this.openGeneration;
        this.shown = true;
        if (this.running === undefined && this.form === undefined) {
          const saved = this.host.savedFolder();
          this.trustFolder(saved);
          const form = await this.newForm(saved ?? os.homedir());
          if (
            opening !== this.openGeneration ||
            !this.shown ||
            this.running !== undefined
          ) {
            return;
          }
          this.form = form;
        }
        this.show();
        return;
      }
      case 'closeClone':
        this.openGeneration++;
        this.shown = false;
        if (this.running === undefined) {
          this.form = undefined;
        }
        this.host.post({ type: 'clone', view: undefined });
        return;
      case 'chooseCloneFolder': {
        if (!this.shown || this.form === undefined) {
          return;
        }
        const from = this.allowedFolder(message.folder);
        const folder = await this.host.chooseFolder(from);
        if (folder !== undefined) {
          this.trustFolder(folder);
          this.host.post({ type: 'cloneFolder', folder });
        }
        return;
      }
      case 'checkCloneTarget': {
        if (!this.shown || this.form === undefined) {
          return;
        }
        const { folder, name } = message;
        const problem =
          nameProblem(name) ??
          (await cloneTargetProblem(folder, name, (server) =>
            this.allowsShare(server),
          ));
        this.host.post({
          type: 'cloneTarget',
          folder,
          name,
          ...(problem !== undefined && { problem }),
        });
        return;
      }
      case 'clone':
        if (!this.shown || this.form === undefined) {
          return;
        }
        await this.start({
          url: message.url.trim(),
          folder: message.folder,
          name: message.name,
        });
        return;
      case 'stopClone':
        this.running?.stop.abort();
        return;
    }
  }

  async openIn(folder: string): Promise<void> {
    this.trustFolder(folder);
    const opening = ++this.openGeneration;
    this.shown = true;
    if (this.running === undefined) {
      const form = await this.newForm(folder);
      if (
        opening !== this.openGeneration ||
        !this.shown ||
        this.running !== undefined
      ) {
        return;
      }
      this.form = form;
    }
    this.show();
  }

  private async newForm(folder: string): Promise<Form> {
    return {
      kind: 'form',
      url: clonableUrl(await this.host.clipboardText()) ?? '',
      folder,
      name: '',
    };
  }

  private async start(ask: CloneAsk): Promise<void> {
    if (this.running !== undefined || this.starting) {
      return;
    }
    this.starting = true;
    try {
      await this.started(ask);
    } finally {
      this.starting = false;
    }
  }

  private trustFolder(folder: string | undefined): void {
    if (folder !== undefined) {
      const server = shareServerOf(folder);
      if (server !== undefined) {
        this.trustedShares.add(server);
      }
    }
  }

  private allowsShare(server: string): boolean {
    if (isLocalShare(server) || this.trustedShares.has(server)) {
      return true;
    }
    const saved = this.host.savedFolder();
    return saved !== undefined && shareServerOf(saved) === server;
  }

  private allowedFolder(candidate: string): string {
    const allowed = (server: string) => this.allowsShare(server);
    for (const folder of [
      candidate,
      this.form?.folder,
      this.host.savedFolder(),
    ]) {
      if (folder !== undefined && isAllowedPath(folder, allowed)) {
        return folder;
      }
    }
    return os.homedir();
  }

  private async started(ask: CloneAsk): Promise<void> {
    const allowed = (server: string) => this.allowsShare(server);
    const problem =
      cloneProblem(ask) ??
      cloneUrlProblem(ask.url, allowed) ??
      (await cloneTargetProblem(ask.folder, ask.name, allowed));
    if (problem !== undefined) {
      this.showForm({ ...ask, message: problem });
      return;
    }
    const target = path.join(ask.folder, ask.name);
    const running: Running = {
      ask,
      target,
      stop: new AbortController(),
      progress: undefined,
    };
    this.running = running;
    this.form = undefined;
    this.host.saveFolder(ask.folder);
    this.log.info(strings.log.cloning(withoutCredentials(ask.url), target));
    this.show();
    this.host.track(this.run(running));
  }

  private async run(running: Running): Promise<void> {
    const { ask, target, stop } = running;
    const url = withoutCredentials(ask.url);
    const cloning = cloningFolder(target);
    let placed = false;
    try {
      try {
        await cloneRepository(
          this.gitPath(),
          ask.folder,
          ask.url,
          path.basename(cloning),
          {
            stop: AbortSignal.any([stop.signal, this.quitting]),
            onProgress: (progress) => this.progressed(running, progress),
          },
        );
      } catch (error) {
        await removeClone(cloning).catch((removing: unknown) => {
          this.log.error(strings.log.removingCloneFailed(cloning));
          this.log.error(removing);
        });
        this.running = undefined;
        if (stop.signal.aborted || this.quitting.aborted) {
          this.log.info(strings.log.cloneStopped(url));
          this.form = { kind: 'form', ...ask };
          if (this.shown) {
            this.show();
          }
          return;
        }
        const text = gitErrorText(error);
        this.log.error(strings.log.cloneFailed(url));
        this.log.error(error instanceof Error ? error : text);
        this.failed(ask, url, text);
        return;
      }
      placed = await placeClone(cloning, target);
    } finally {
      if (this.running === running) {
        this.running = undefined;
      }
    }
    if (!placed) {
      const kept = strings.clone.keptAside(target, cloning);
      this.log.error(strings.log.cloneFailed(url));
      this.log.error(plainOf(kept));
      this.failed(ask, url, kept);
      return;
    }
    this.log.info(strings.log.cloned(url, target));
    if (this.shown) {
      this.shown = false;
      this.host.post({ type: 'clone', view: undefined });
    } else {
      this.host.post({
        type: 'notice',
        level: 'info',
        message: strings.messages.cloned(url, target),
      });
    }
    await this.host.open(target);
  }

  private failed(ask: CloneAsk, url: string, message: Sentence): void {
    this.form = { kind: 'form', ...ask, message };
    if (this.shown) {
      this.show();
    } else {
      this.host.post({
        type: 'notice',
        level: 'error',
        message: strings.messages.couldNotClone(url, message),
      });
    }
  }

  private progressed(running: Running, progress: CloneProgress): void {
    const { progress: last } = running;
    if (last?.phase === progress.phase && last.percent === progress.percent) {
      return;
    }
    running.progress = progress;
    if (this.shown && this.running === running) {
      this.show();
    }
  }

  private showForm(form: Omit<Form, 'kind'>): void {
    this.form = { kind: 'form', ...form };
    this.shown = true;
    this.show();
  }

  private show(): void {
    const { running } = this;
    this.host.post({
      type: 'clone',
      view:
        running === undefined
          ? this.form
          : {
              kind: 'running',
              url: running.ask.url,
              target: running.target,
              ...(running.progress !== undefined && {
                progress: running.progress,
              }),
            },
    });
  }
}
