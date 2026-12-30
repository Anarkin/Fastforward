import type { ReactNode } from 'react';
import type { Sentence } from '../shared/sentences';

export type MenuIcon =
  | 'sevenZip'
  | 'terminal'
  | 'commander'
  | 'git'
  | 'viewer'
  | 'diff'
  | 'editor'
  | 'canvas'
  | 'http'
  | 'paint'
  | 'settings';

export type MenuDetail = string | { readonly hash: string };

export const detailText = (detail: MenuDetail): string =>
  typeof detail === 'string' ? detail : detail.hash;

export type ContextMenuItem =
  | {
      readonly label: string;
      readonly content?: ReactNode;
      readonly sentence?: Sentence;
      readonly path?: boolean;
      readonly name?: boolean;
      readonly hash?: boolean;
      readonly icon?: MenuIcon;
      readonly title?: Sentence;
      readonly titleCut?: boolean;
      readonly onClick?: () => void;
      readonly submenu?: readonly ContextMenuItem[];
      readonly filtered?: boolean;
      readonly disabled?: boolean;
      readonly struck?: boolean;
      readonly checked?: boolean;
      readonly onRemove?: () => void;
      readonly removeTitle?: string;
      readonly accessKey?: string | undefined;
      readonly keywords?: string | undefined;
      readonly identity?: string;
      readonly details?: readonly MenuDetail[];
      readonly detailsBlank?: boolean;
      readonly note?: string;
    }
  | { readonly separator: true };

export interface OpenMenu {
  readonly x: number;
  readonly y: number;
  readonly items: readonly ContextMenuItem[];
  readonly trigger?: string;
  readonly filtered?: boolean;
}
