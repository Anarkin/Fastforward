import { strings } from '../lib/shared/strings';

export interface WindowCloseAsk {
  asksBeforeClosing(window: string): boolean;
  askToCloseWindow(window: string): boolean;
  unsavedInWindow(window: string): readonly string[];
  saveWindow(window: string): Promise<boolean>;
  quitWaits(ends: boolean): Promise<void>;
}

export interface NativeClosePrompt {
  readonly title: string;
  readonly message: string;
  readonly detail?: string;
  readonly choices: readonly string[];
  readonly defaultId: number;
  readonly cancelId: number;
}

export type CloseDecision = 'save' | 'close' | 'cancel';

export function nativeClosePrompt(unsaved: readonly string[]): {
  readonly prompt: NativeClosePrompt;
  readonly choiceOf: (response: number) => CloseDecision;
} {
  if (unsaved.length > 0) {
    return {
      prompt: {
        title: strings.confirm.closeWindowTitle,
        message: strings.confirm.saveTitle,
        detail: unsaved.join('\n'),
        choices: [
          strings.confirm.saveAll,
          strings.confirm.dontSave,
          strings.confirm.cancel,
        ],
        defaultId: 0,
        cancelId: 2,
      },
      choiceOf: (response) =>
        response === 0 ? 'save' : response === 1 ? 'close' : 'cancel',
    };
  }
  return {
    prompt: {
      title: strings.confirm.closeWindowTitle,
      message: strings.confirm.closeWindowTitle,
      choices: [strings.confirm.close, strings.confirm.cancel],
      defaultId: 0,
      cancelId: 1,
    },
    choiceOf: (response) => (response === 0 ? 'close' : 'cancel'),
  };
}

export interface ConfirmingWindow {
  readonly id: string;
  readonly closing: boolean;
  readonly responsive: boolean;
  confirming: boolean;
  readonly isOpen: () => boolean;
  readonly isLast?: () => boolean;
  readonly show: () => void;
  readonly close: () => void;
}

export function holdWindowClose(
  window: ConfirmingWindow,
  asking: WindowCloseAsk | undefined,
  prompt: (options: NativeClosePrompt) => Promise<number>,
): boolean {
  if (window.closing) {
    return false;
  }
  if (window.confirming) {
    window.show();
    return true;
  }
  if (asking?.asksBeforeClosing(window.id) !== true) {
    return false;
  }
  window.show();
  if (window.responsive && asking.askToCloseWindow(window.id)) {
    return true;
  }
  window.confirming = true;
  const { prompt: options, choiceOf } = nativeClosePrompt(
    asking.unsavedInWindow(window.id),
  );
  void prompt(options)
    .then(async (response) => {
      if (!window.isOpen()) {
        return;
      }
      const decision = choiceOf(response);
      if (decision === 'cancel') {
        return;
      }
      if (decision === 'save' && !(await asking.saveWindow(window.id))) {
        return;
      }
      if (!window.isOpen()) {
        return;
      }
      await asking.quitWaits(window.isLast?.() ?? false);
      if (window.isOpen()) {
        window.close();
      }
    })
    .catch(() => undefined)
    .finally(() => {
      window.confirming = false;
    });
  return true;
}
