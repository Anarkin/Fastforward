import type { TabMessage } from '../shared/protocol';
import { normalizeSelection } from '../shared/selectedPaths';
import type { CommitNavigation } from './commitNavigation';
import type { Diffs } from './diffs';
import type { DiffTexts } from './diffTexts';
import type { GitStorage } from './storage';
import { abortLoading, notInHistory, type Context } from './tabContext';
import {
  hiddenSides,
  pickable,
  select,
  stillThere,
  unselect,
  validSelection,
} from './tabState';
import { mergesHidingCommit } from './tabLayout';
import type { TreePaths } from './treePaths';

export type SelectionMessage = Extract<
  TabMessage,
  {
    readonly type:
      | 'selectCommit'
      | 'selectFile'
      | 'loadTree'
      | 'loadTexts'
      | 'prefetchDiff'
      | 'prefetchTexts'
      | 'loadFileDiff';
  }
>;

export class Selections {
  constructor(
    private readonly storage: GitStorage,
    private readonly diffs: Diffs,
    private readonly diffTexts: DiffTexts,
    private readonly treePaths: TreePaths,
    private readonly commitNavigation: () => CommitNavigation,
    private readonly save: (saving: Promise<void>) => void,
  ) {}

  async receive(
    context: Context,
    message: SelectionMessage,
    picked?: number,
    isLatest: () => boolean = () => true,
  ): Promise<void> {
    switch (message.type) {
      case 'selectCommit':
        if (context.tab.selection !== picked || !isLatest()) {
          return;
        }
        context.tab.prefetching?.controller.abort();
        context.tab.selection = message.selection;
        if (message.hash === undefined) {
          abortLoading(context.tab);
          unselect(context.tab);
          this.remember(context);
          return;
        }
        if (!pickable(context.tab, message.hash)) {
          const hidden = hiddenSides(context.tab, message.hash);
          if (
            validSelection(message.hash) &&
            hidden.length > 0 &&
            hidden.every(
              (side) => mergesHidingCommit(context.tab, side).length > 0,
            )
          ) {
            await this.commitNavigation().showCommit(
              context,
              message.hash,
              message.selection,
            );
          } else {
            notInHistory(context, message.hash);
          }
          return;
        }
        this.commitNavigation().visit(context, message.hash, message.replace);
        select(context.tab, message.hash);
        this.remember(context);
        await this.diffs.sendCommit(context);
        return;
      case 'selectFile':
        if (this.isSelected(context, message.hash)) {
          const { path, paths } = normalizeSelection(
            message.path,
            message.paths,
          );
          context.tab.path = path;
          context.tab.paths = paths;
          context.tab.area = message.area;
          this.remember(context);
          await this.diffs.sendDiff(context, message.hash);
        }
        return;
      case 'loadTree':
        if (this.isSelected(context, message.hash)) {
          await this.treePaths.sendTree(context, message.hash);
        }
        return;
      case 'loadTexts':
        if (this.isSelected(context, message.hash)) {
          await this.diffTexts.sendTexts(context, message);
        }
        return;
      case 'prefetchDiff':
        await this.diffs.prefetchDiff(context, message.hash);
        return;
      case 'prefetchTexts':
        if (context.tab.prefetching?.hash === message.hash) {
          await this.diffTexts.prefetchTexts(
            context,
            message.hash,
            message.texts,
          );
        }
        return;
      case 'loadFileDiff':
        if (this.isSelected(context, message.hash)) {
          await this.diffs.sendFileDiff(
            context,
            message.hash,
            message.path,
            message.diff,
          );
        }
        return;
      default:
        return message satisfies never;
    }
  }

  remember({ root, tab }: Context): void {
    this.save(
      this.storage.setSelection(
        root,
        tab.hash === undefined
          ? undefined
          : {
              hash: tab.hash,
              ...(tab.path !== undefined && { path: tab.path }),
              ...(tab.area !== undefined && { area: tab.area }),
            },
      ),
    );
  }

  private known(context: Context, hash: string): boolean {
    if (stillThere(context.tab)(hash)) {
      return true;
    }
    notInHistory(context, hash);
    return false;
  }

  private isSelected(context: Context, hash: string): boolean {
    return this.known(context, hash) && hash === context.tab.hash;
  }
}
