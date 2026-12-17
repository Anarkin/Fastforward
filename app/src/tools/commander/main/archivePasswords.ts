import { postTool, type Page } from '../../../shell/main/toolContract';
import type { CommanderAccess } from './access';

export type ArchivePasswordsAccess = Pick<CommanderAccess, 'archives'>;

export class ArchivePasswords {
  private passwordAsks = 0;
  private readonly passwordsAsked = new Map<
    number,
    {
      readonly page: Page;
      readonly answer: (password: string | undefined) => void;
    }
  >();

  constructor(private readonly access: ArchivePasswordsAccess) {}

  async passwordGiven(
    page: Page,
    file: string,
    wrong: boolean,
    signal?: AbortSignal,
  ): Promise<boolean> {
    const { archives } = this.access;
    if (archives === undefined || page.disposed || signal?.aborted === true) {
      return false;
    }
    archives.usePassword(file, undefined);
    this.cancelPasswords(page);
    const ask = ++this.passwordAsks;
    const password = await new Promise<string | undefined>((resolve) => {
      const onAbort = () => {
        if (this.passwordsAsked.delete(ask)) {
          if (!page.disposed) {
            postTool.commander(page, { type: 'cancelPassword', ask });
          }
          resolve(undefined);
        }
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      this.passwordsAsked.set(ask, {
        page,
        answer: (given) => {
          signal?.removeEventListener('abort', onAbort);
          resolve(given);
        },
      });
      postTool.commander(page, {
        type: 'askPassword',
        ask,
        name: file,
        wrong,
      });
    });
    if (password === undefined) {
      return false;
    }
    archives.usePassword(file, password);
    return true;
  }

  cancelPasswords(of: Page): void {
    for (const [ask, { page, answer }] of this.passwordsAsked) {
      if (page === of || page.disposed) {
        this.passwordsAsked.delete(ask);
        if (!page.disposed) {
          postTool.commander(page, { type: 'cancelPassword', ask });
        }
        answer(undefined);
      }
    }
  }

  cancelAll(): void {
    for (const [ask, { page, answer }] of this.passwordsAsked) {
      this.passwordsAsked.delete(ask);
      if (!page.disposed) {
        postTool.commander(page, { type: 'cancelPassword', ask });
      }
      answer(undefined);
    }
  }

  answerPassword(page: Page, ask: unknown, password: unknown): void {
    if (
      typeof ask !== 'number' ||
      (password !== undefined && typeof password !== 'string')
    ) {
      return;
    }
    const asked = this.passwordsAsked.get(ask);
    if (asked !== undefined && asked.page === page) {
      this.passwordsAsked.delete(ask);
      asked.answer(
        password !== undefined && /[\r\n]/.test(password)
          ? undefined
          : password,
      );
    }
  }
}
