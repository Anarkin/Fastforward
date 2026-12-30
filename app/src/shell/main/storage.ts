import { isObject } from '../../lib/main/json';
import type { FileColor } from '../../lib/shared/fileColors';
import { normalizedShortcut } from '../../lib/shared/keymap';
import {
  noticeSecondsBounds,
  recentFoldersBounds,
  tipDelayBounds,
  wheelRowsBounds,
  type Settings,
} from './settings';
import type { UserSettings } from './userSettings';
import type { ImageView, TextView } from '../shared/views';
import {
  defaultNoticeTimes,
  defaultCharacterTipDelay,
  defaultTipDelay,
  type NoticeTimes,
} from '../shared/notices';
import type { ToolId } from '../shared/tools';
import { savedLayout, type Layout } from './windows';
import type { Store } from '../../lib/main/stateStore';
import { savedTabOf, sameTab, type SavedTab } from './savedTabs';

export const tabsKey = 'tabs';
export const activeTabKey = 'activeTab';
export const windowsKey = 'windows';
const viewsKey = 'tabViews';
const toolsKey = 'tools';
const commandOfferedKey = 'terminalCommandOffered';
export const maxRecentItems = recentFoldersBounds[1];

const [minWheelRows, maxWheelRows] = wheelRowsBounds;

const [minTipDelay, maxTipDelay] = tipDelayBounds;

const tipDelayOf = (delay: number, fallback: number): number =>
  Number.isFinite(delay)
    ? Math.min(maxTipDelay, Math.max(minTipDelay, Math.round(delay)))
    : fallback;

const shortestNotice = noticeSecondsBounds[0] * 1000;
const longestNotice = noticeSecondsBounds[1] * 1000;

const secondsOr = (seconds: number, otherwise: number) =>
  Number.isFinite(seconds)
    ? Math.min(
        longestNotice,
        Math.max(shortestNotice, Math.round(seconds * 1000)),
      )
    : otherwise;

const textViewKeys = [
  'wordWrap',
  'showWhitespace',
  'highlightSyntax',
  'highlightOccurrences',
] as const;

export const isPersistedTab = (tab: SavedTab): boolean =>
  tab.tool !== 'http' && (tab.tool !== 'paint' || tab.root !== undefined);

function persistedLayoutOf(layout: Layout): Layout {
  const filtered = layout.flatMap((window) => {
    const own = window.tabs.filter(isPersistedTab);
    if (window.tabs.length > 0 && own.length === 0) {
      return [];
    }
    const active =
      window.active === undefined
        ? undefined
        : own.some((tab) => tab.id === window.active)
          ? window.active
          : own[0]?.id;
    return [
      {
        id: window.id,
        tabs: own,
        ...(active !== undefined && { active }),
      },
    ];
  });
  return filtered.length > 0
    ? filtered
    : [{ id: layout[0]?.id ?? '1', tabs: [] }];
}

export class Storage {
  private writes = 0;
  private live:
    | {
        readonly layout: Layout;
        readonly tabs: readonly SavedTab[];
        readonly pending: boolean;
        readonly saved?: unknown;
        readonly windows?: unknown;
        readonly active?: unknown;
      }
    | undefined;
  private read:
    | {
        readonly saved: unknown;
        readonly windows: unknown;
        readonly active: unknown;
        readonly layout: Layout;
        readonly tabs: readonly SavedTab[];
      }
    | undefined;

  constructor(
    private readonly userSettings: UserSettings,
    private readonly state: Store,
  ) {}

  private get settings(): Settings {
    return this.userSettings.settings;
  }

  get layout(): Layout {
    return this.activeState().layout;
  }

  get savedTabs(): readonly SavedTab[] {
    return this.activeState().tabs;
  }

  private activeState(): {
    readonly layout: Layout;
    readonly tabs: readonly SavedTab[];
  } {
    const { live } = this;
    if (
      live !== undefined &&
      (live.pending ||
        (live.saved === this.state.get(tabsKey) &&
          live.windows === this.state.get(windowsKey) &&
          live.active === this.state.get(activeTabKey)))
    ) {
      return live;
    }
    this.live = undefined;
    return this.current();
  }

  private current(): NonNullable<Storage['read']> {
    const saved = this.state.get(tabsKey);
    const windows = this.state.get(windowsKey);
    const active = this.state.get(activeTabKey);
    const { read } = this;
    if (
      read !== undefined &&
      read.saved === saved &&
      read.windows === windows &&
      read.active === active
    ) {
      return read;
    }
    const ids = new Set<string>();
    const layout = savedLayout(
      (Array.isArray(saved)
        ? saved.flatMap((each) => savedTabOf(each) ?? [])
        : []
      ).filter(
        (tab) =>
          isPersistedTab(tab) && !ids.has(tab.id) && Boolean(ids.add(tab.id)),
      ),
      windows,
      active,
    );
    this.read = {
      saved,
      windows,
      active,
      layout,
      tabs: layout.flatMap((window) => window.tabs),
    };
    return this.read;
  }

  async setLayout(layout: Layout): Promise<void> {
    const write = ++this.writes;
    const savedBefore = this.current().tabs;
    const liveTabs = layout.flatMap((window) => window.tabs);
    this.live = {
      layout,
      tabs: liveTabs,
      pending: true,
    };
    const persisted = persistedLayoutOf(layout);
    const tabs = persisted.flatMap((window) => window.tabs);
    const tabsChanged =
      tabs.length !== savedBefore.length ||
      tabs.some((tab, index) => !sameTab(tab, savedBefore[index]));
    const windows = persisted.map(({ id, tabs: own, active }) => ({
      id,
      tabs: own.map((tab) => tab.id),
      ...(active !== undefined && { active }),
    }));
    try {
      await Promise.all([
        tabsChanged
          ? this.state.update(
              tabsKey,
              tabs.map(({ id, tool, root, compare, version, pinned }) => ({
                id,
                tool,
                ...(root !== undefined && { root }),
                ...(compare !== undefined && {
                  compare: {
                    old: compare.old,
                    new: compare.new,
                    ...(compare.oldVersion !== undefined && {
                      oldVersion: {
                        rev: compare.oldVersion.rev,
                        file: compare.oldVersion.file,
                      },
                    }),
                    ...(compare.newVersion !== undefined && {
                      newVersion: {
                        rev: compare.newVersion.rev,
                        file: compare.newVersion.file,
                      },
                    }),
                  },
                }),
                ...(version !== undefined && {
                  version: { rev: version.rev, file: version.file },
                }),
                ...(pinned === true && { pinned }),
              })),
            )
          : undefined,
        JSON.stringify(windows) === JSON.stringify(this.state.get(windowsKey))
          ? undefined
          : this.state.update(windowsKey, windows),
        this.state.get(activeTabKey) === undefined
          ? undefined
          : this.state.update(activeTabKey, undefined),
      ]);
    } finally {
      if (this.writes === write) {
        this.live = {
          layout,
          tabs: liveTabs,
          pending: false,
          saved: this.state.get(tabsKey),
          windows: this.state.get(windowsKey),
          active: this.state.get(activeTabKey),
        };
      }
    }
  }

  get savedViews(): unknown {
    return this.state.get(viewsKey);
  }

  async setSavedViews(views: unknown): Promise<void> {
    if (isObject(views)) {
      const ephemeralIds = new Set(
        this.activeState()
          .tabs.filter((tab) => !isPersistedTab(tab))
          .map((tab) => tab.id),
      );
      const entries = Object.entries(views);
      if (entries.some(([key]) => ephemeralIds.has(key))) {
        const persisted = Object.fromEntries(
          entries.filter(([key]) => !ephemeralIds.has(key)),
        );
        await this.state.update(viewsKey, persisted);
        return;
      }
    }
    await this.state.update(viewsKey, views);
  }

  get commandOffered(): boolean {
    return this.state.get(commandOfferedKey) === true;
  }

  async setCommandOffered(): Promise<void> {
    await this.state.update(commandOfferedKey, true);
  }

  get fileColors(): readonly FileColor[] {
    return this.settings.tools.commander.fileColors;
  }

  get dateFormat(): string {
    return this.settings.dateFormat;
  }

  get wheelRows(): number {
    const rows = this.settings.scrolling.wheelRows;
    return Number.isFinite(rows)
      ? Math.min(maxWheelRows, Math.max(minWheelRows, Math.round(rows)))
      : minWheelRows;
  }

  get smoothScrolling(): boolean {
    return this.settings.scrolling.smooth;
  }

  get smoothSnap(): boolean {
    return this.settings.scrolling.smoothSnap;
  }

  get tipDelay(): number {
    return tipDelayOf(
      this.settings.tooltips.delayMilliseconds,
      defaultTipDelay,
    );
  }

  get characterTipDelay(): number {
    return tipDelayOf(
      this.settings.tooltips.characterDelayMilliseconds,
      defaultCharacterTipDelay,
    );
  }

  get noticeTimes(): NoticeTimes {
    const { info, error } = this.settings.notices;
    const least = secondsOr(info.leastSeconds, defaultNoticeTimes.least);
    const errorLeast = secondsOr(
      error.leastSeconds,
      defaultNoticeTimes.errorLeast,
    );
    return {
      least,
      most: Math.max(
        least,
        secondsOr(info.mostSeconds, defaultNoticeTimes.most),
      ),
      errorLeast,
      errorMost: Math.max(
        errorLeast,
        secondsOr(error.mostSeconds, defaultNoticeTimes.errorMost),
      ),
    };
  }

  get textView(): TextView {
    const { wordWrap, showWhitespace, highlightSyntax, highlightOccurrences } =
      this.settings.text;
    return { wordWrap, showWhitespace, highlightSyntax, highlightOccurrences };
  }

  async setTextView(view: TextView): Promise<void> {
    const { textView } = this;
    await Promise.all(
      textViewKeys
        .filter((key) => view[key] !== textView[key])
        .map((key) => this.userSettings.setText(key, view[key])),
    );
  }

  get imageView(): ImageView {
    return { realSize: this.settings.tools.viewer.realSize };
  }

  get captureShortcut(): string {
    const { enabled, shortcut } = this.settings.tools.capture;
    return enabled ? (normalizedShortcut(shortcut) ?? '') : '';
  }

  get sizerShortcut(): string {
    const { enabled, shortcut } = this.settings.tools.sizer;
    return enabled ? (normalizedShortcut(shortcut) ?? '') : '';
  }

  async setImageView(view: ImageView): Promise<void> {
    if (view.realSize !== this.imageView.realSize) {
      await this.userSettings.setIn('viewer', 'realSize', view.realSize);
    }
  }

  get recentFolders(): number {
    const count = this.settings.tabs.recentFolders;
    return Number.isFinite(count)
      ? Math.min(
          maxRecentItems,
          Math.max(recentFoldersBounds[0], Math.round(count)),
        )
      : recentFoldersBounds[0];
  }
}

export function toolState(state: Store, tool: ToolId): Store {
  const tools = (): Record<string, unknown> => {
    const all = state.get(toolsKey);
    return isObject(all) ? all : {};
  };
  const own = (): Record<string, unknown> => {
    const saved = tools()[tool];
    return isObject(saved) ? { ...saved } : {};
  };
  return {
    get: (key) => own()[key],
    update: (key, value) => {
      const next = own();
      if (value === undefined) {
        delete next[key];
      } else {
        next[key] = value;
      }
      return state.update(toolsKey, { ...tools(), [tool]: next });
    },
  };
}
