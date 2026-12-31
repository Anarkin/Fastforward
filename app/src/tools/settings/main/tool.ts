import { sameJson } from '../../../lib/shared/objects';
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
    .map(({ keys, problems, warnings, ...known }): Setting => ({
      path: pathOf(keys),
      ...known,
      ...(problems.length > 0 && { problems }),
      ...(warnings.length > 0 && { warnings }),
    }));
  const told = new Set(
    settings.flatMap(({ problems = [], warnings = [] }) =>
      [...problems, ...warnings].map(plainOf),
    ),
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
  private revealing:
    { readonly path: string; readonly token: number } | undefined;
  private revealToken = 0;
  private applying: { readonly page: Page; readonly path: string } | undefined;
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
    const pending = this.revealing;
    if (pending !== undefined) {
      this.revealing = undefined;
      postTool.settings(page, { type: 'reveal', path: pending.path });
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
    this.revealing = undefined;
    postTool.settings(page, { type: 'closed', tab: tab.id });
    for (const [shownIn, shown] of this.shown) {
      if (shown === tab.id) {
        this.shown.delete(shownIn);
      }
    }
  }

  async receive(page: Page, raw: unknown): Promise<void> {
    if (!this.shown.has(page)) {
      return;
    }
    const message = settingsToHostDecoder.decode(raw);
    if (message === undefined) {
      return;
    }
    switch (message.type) {
      case 'change':
        await this.change(page, message.path, message.value);
        return;
      case 'reset':
        await this.reset(page, message.path);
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
    const [path] = paths;
    if (path === undefined) {
      await this.newTab(page);
      return;
    }
    const token = ++this.revealToken;
    this.revealing = { path, token };
    try {
      await this.openTab(page);
    } catch (error) {
      if (this.revealing?.token === token) {
        this.revealing = undefined;
      }
      throw error;
    }
  }

  newTab(page: Page): Promise<void> {
    this.revealing = undefined;
    return this.openTab(page);
  }

  private openTab(page: Page): Promise<void> {
    return this.shell.open(page, 'settings', [undefined], true);
  }

  reloadSettings(): void {}

  quit(): void {
    this.stopListening();
    this.shown.clear();
    this.revealing = undefined;
  }

  private change(page: Page, path: string, value: unknown): Promise<void> {
    const known = this.access.userSettings
      .known()
      .find(({ keys }) => pathOf(keys) === path);
    if (known === undefined) {
      return Promise.resolve();
    }
    const { problems, saving } = this.apply([{ keys: known.keys, value }], {
      page,
      path,
    });
    if (problems.length > 0) {
      postTool.settings(page, { type: 'refused', path, problems });
    }
    return saving;
  }

  private reset(page: Page, path: string): Promise<void> {
    const known = this.access.userSettings
      .known()
      .find(({ keys }) => pathOf(keys) === path);
    if (known === undefined) {
      return Promise.resolve();
    }
    if (known.problems.length === 0 && sameJson(known.value, known.usual)) {
      if (this.access.userSettings.changeable) {
        this.post(page, path);
      } else {
        this.postAll();
      }
      return Promise.resolve();
    }
    return this.apply([{ keys: known.keys, value: known.usual }], {
      page,
      path,
    }).saving;
  }

  private apply(
    changes: readonly SettingValue[],
    applying?: { readonly page: Page; readonly path: string },
  ): {
    readonly problems: ListedSettings['problems'];
    readonly saving: Promise<void>;
  } {
    const { userSettings, applied } = this.access;
    if (!userSettings.changeable) {
      this.postAll();
      return { problems: [], saving: Promise.resolve() };
    }
    const before = userSettings.settings;
    this.applying = applying;
    let changed: ReturnType<UserSettings['change']>;
    try {
      changed = userSettings.change(changes);
    } finally {
      this.applying = undefined;
    }
    const { problems, saving, persisted } = changed;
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
      this.post(
        page,
        this.applying?.page === page ? this.applying.path : undefined,
      );
    }
  }

  private post(page: Page, applied?: string): void {
    postTool.settings(page, {
      type: 'listed',
      ...(applied !== undefined && { applied }),
      ...listedSettings(this.access.userSettings),
    });
  }
}
