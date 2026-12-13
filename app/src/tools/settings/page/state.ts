import type { ListedSettings, SettingsToWebview } from '../shared/protocol';
import { blankView, type SettingsView } from './tabView';

export type Wanted = { readonly field: string } | { readonly section: string };

export interface SettingsSource {
  readonly tab: string | undefined;
  readonly listed: ListedSettings | undefined;
  readonly views: ReadonlyMap<string, SettingsView>;
  readonly sent: ReadonlySet<string>;
  readonly section: string | undefined;
  readonly wanted: Wanted | undefined;
  readonly confirming: boolean;
}

export interface SettingsActions {
  readonly receive: (message: SettingsToWebview) => void;
  readonly change: (path: string, value: unknown) => void;
  readonly draft: (path: string, value: unknown) => void;
  readonly reset: (path: string) => void;
  readonly resetAll: () => void;
  readonly confirm: (confirming: boolean) => void;
  readonly type: (field: string, text: string | undefined) => void;
  readonly expand: (item: string, expanded: boolean) => void;
  readonly updateView: (patch: Partial<SettingsView>) => void;
  readonly atSection: (section: string | undefined) => void;
  readonly want: (wanted: Wanted | undefined) => void;
  readonly keepTabs: () => void;
  readonly releaseTab: (tab: string) => string | undefined;
}

export type SettingsState = SettingsSource & SettingsActions;

export const settingsDefaults: SettingsSource = {
  tab: undefined,
  listed: undefined,
  views: new Map(),
  sent: new Set(),
  section: undefined,
  wanted: undefined,
  confirming: false,
};

export function shownView({
  tab,
  views,
}: Pick<SettingsSource, 'tab' | 'views'>): SettingsView {
  return (tab === undefined ? undefined : views.get(tab)) ?? blankView;
}
