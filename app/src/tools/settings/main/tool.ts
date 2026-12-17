import { strings } from '../../../lib/shared/strings';
import { plainOf } from '../../../lib/shared/sentences';
import type {
  SettingValue,
  UserSettings,
} from '../../../shell/main/userSettings';
import {
  postTool,
  unattachedShell,
  type Page,
  type ShellAccess,
  type Tab,
  type TabName,
  type Tool,
} from '../../../shell/main/toolContract';
import {
  settingsToHostDecoder,
  viewVersion,
  type ListedSettings,
  type Setting,
} from '../shared/protocol';

export interface SettingsAccess {
  readonly userSettings: UserSettings;
  readonly applied: (
    before: UserSettings['settings'],
    after: UserSettings['settings'],
  ) => void;
  readonly typing: () => void;
}

const pathOf = (keys: readonly string[]) => keys.join('.');

export function listedSettings(user: UserSettings): ListedSettings {
  const settings = user
    .known()
    .map(({ keys, problems, ...known }): Setting => ({
      path: pathOf(keys),
      ...known,
      ...(problems.length > 0 && { problems }),
    }));
  const told = new Set(
    settings.flatMap(({ problems = [] }) => problems.map(plainOf)),
  );
  return {
    settings,
    problems: user.problems.filter((problem) => !told.has(plainOf(problem))),
    changeable: user.changeable,
  };
}

export class SettingsTool implements Tool {
  readonly viewVersion = viewVersion;
  private shell: ShellAccess = unattachedShell;
  private readonly shown = new Map<Page, string>();
  private revealing: string | undefined;
  private readonly stopListening: () => void;

  constructor(private readonly access: SettingsAccess) {
    this.stopListening = access.userSettings.listen(() => this.postAll());
  }

  attach(shell: ShellAccess): void {
    this.shell = shell;
  }

  ready(): void {}

  show(page: Page, tab: Tab): Promise<void> {
    for (const [other, shown] of this.shown) {
      if (shown === tab.id && other !== page) {
        this.hide(other);
      }
    }
    this.shown.set(page, tab.id);
    postTool.settings(page, { type: 'show', tab: tab.id });
    this.post(page);
    const path = this.revealing;
    if (path !== undefined) {
      this.revealing = undefined;
      postTool.settings(page, { type: 'reveal', path });
    }
    return Promise.resolve();
  }

  shows(page: Page, tab: Tab): boolean {
    return this.shown.get(page) === tab.id;
  }

  hide(page: Page): void {
    if (this.shown.delete(page)) {
      postTool.settings(page, { type: 'hide' });
    }
  }

  preload(): Promise<void> {
    return Promise.resolve();
  }

  closed(page: Page, tab: Tab): void {
    postTool.settings(page, { type: 'closed', tab: tab.id });
    for (const [shownIn, shown] of this.shown) {
      if (shown === tab.id) {
        this.shown.delete(shownIn);
      }
    }
  }

  async receive(page: Page, raw: unknown): Promise<void> {
    const message = settingsToHostDecoder.decode(raw);
    if (message === undefined) {
      return;
    }
    switch (message.type) {
      case 'change':
        await this.change(page, message.path, message.value);
        return;
      case 'reset':
        await this.reset(message.path);
        return;
      case 'typing':
        this.access.typing();
        return;
      default:
        message satisfies never;
    }
  }

  refreshShown(page: Page): Promise<void> {
    this.post(page);
    return Promise.resolve();
  }

  names(tabs: readonly Tab[]): ReadonlyMap<string, TabName> {
    return new Map(
      tabs.map((tab) => [tab.id, { name: strings.tools.settings }]),
    );
  }

  pathOf(): string | undefined {
    return undefined;
  }

  visited(): void {}

  async open(page: Page, paths: readonly string[]): Promise<void> {
    this.revealing = paths[0];
    try {
      await this.newTab(page);
    } finally {
      this.revealing = undefined;
    }
  }

  newTab(page: Page): Promise<void> {
    return this.shell.open(page, 'settings', [undefined], true);
  }

  reloadSettings(): void {}

  quit(): void {
    this.stopListening();
    this.shown.clear();
  }

  private change(page: Page, path: string, value: unknown): Promise<void> {
    const known = this.access.userSettings
      .known()
      .find(({ keys }) => pathOf(keys) === path);
    if (known === undefined) {
      return Promise.resolve();
    }
    const { problems, saving } = this.apply([{ keys: known.keys, value }]);
    if (problems.length > 0) {
      postTool.settings(page, { type: 'refused', path, problems });
    }
    return saving;
  }

  private reset(path: string): Promise<void> {
    return this.apply(
      this.access.userSettings
        .known()
        .filter(
          ({ keys, value, usual, problems }) =>
            pathOf(keys) === path &&
            (problems.length > 0 ||
              JSON.stringify(value) !== JSON.stringify(usual)),
        )
        .map(({ keys, usual }) => ({ keys, value: usual })),
    ).saving;
  }

  private apply(changes: readonly SettingValue[]): {
    readonly problems: ListedSettings['problems'];
    readonly saving: Promise<void>;
  } {
    const { userSettings, applied } = this.access;
    if (!userSettings.changeable) {
      this.postAll();
      return { problems: [], saving: Promise.resolve() };
    }
    const before = userSettings.settings;
    const { problems, saving, persisted } = userSettings.change(changes);
    if (problems.length > 0 || changes.length === 0) {
      return { problems, saving: Promise.resolve() };
    }
    const after = userSettings.settings;
    applied(before, after);
    const done = saving.then(
      async () => {
        if (!(await persisted)) {
          applied(after, userSettings.settings);
        }
      },
      (error: unknown) => {
        applied(after, userSettings.settings);
        throw error;
      },
    );
    return { problems: [], saving: done };
  }

  private postAll(): void {
    for (const page of this.shown.keys()) {
      this.post(page);
    }
  }

  private post(page: Page): void {
    postTool.settings(page, {
      type: 'listed',
      ...listedSettings(this.access.userSettings),
    });
  }
}
