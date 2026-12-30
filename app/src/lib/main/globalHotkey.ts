export interface GlobalHotkey {
  bind(shortcut: string, onPress: () => void): Promise<boolean>;
  unbind(): Promise<void>;
  close(): void;
}

export interface GlobalHotkeyHub {
  slot(): GlobalHotkey;
  close(): void;
}

export interface ShortcutBindingOptions {
  readonly hotkey: GlobalHotkey | undefined;
  readonly defaultShortcut?: string;
  readonly onTrigger: () => void;
  readonly onFailed: (
    shortcut: string,
    suppressNotice: boolean,
    reloading: boolean,
  ) => void;
  readonly onUnbound?: (reason: 'empty' | 'failed') => void;
}

export class ShortcutBinding {
  private stopped = false;
  private bindSeq = 0;
  private binding = false;
  private bindChain: Promise<void> = Promise.resolve();
  private boundKey = '';
  private warnedShortcut = '';

  constructor(private readonly options: ShortcutBindingOptions) {}

  sync(enabled: boolean, shortcut: string, reloading = false): Promise<void> {
    const { hotkey } = this.options;
    if (hotkey === undefined || this.stopped) {
      return Promise.resolve();
    }
    const trimmed = enabled ? shortcut.trim() : '';
    if (!this.binding && trimmed === this.boundKey) {
      return Promise.resolve();
    }
    const seq = ++this.bindSeq;
    this.binding = true;
    if (trimmed === '') {
      this.options.onUnbound?.('empty');
    }
    const run = this.bindChain.then(async () => {
      if (this.bindSeq !== seq || this.stopped) {
        return;
      }
      try {
        if (trimmed === '') {
          await hotkey.unbind();
          if (this.bindSeq === seq && !this.stopped) {
            this.boundKey = '';
            this.warnedShortcut = '';
          }
          return;
        }
        const ok = await hotkey.bind(trimmed, () => {
          if (!this.stopped) {
            this.options.onTrigger();
          }
        });
        if (this.bindSeq !== seq || this.stopped) {
          return;
        }
        if (ok) {
          this.boundKey = trimmed;
          this.warnedShortcut = '';
        } else {
          this.boundKey = '';
          if (this.warnedShortcut !== trimmed) {
            this.warnedShortcut = trimmed;
            this.options.onFailed(
              trimmed,
              trimmed === this.options.defaultShortcut,
              reloading,
            );
          }
          this.options.onUnbound?.('failed');
        }
      } finally {
        if (this.bindSeq === seq) {
          this.binding = false;
        }
      }
    });
    this.bindChain = run.catch(() => undefined);
    return run;
  }

  close(): void {
    this.stopped = true;
    this.bindSeq += 1;
    this.options.hotkey?.close();
  }
}
