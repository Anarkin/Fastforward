import { BlobTexts } from './blobTexts';
import { uniqueTexts } from '../../../components/diff/main/textRequests';
import { readBlobs, readFile } from './files';
import { workingTreeSide } from '../../../lib/shared/comparisons';
import { isFullHash } from '../../../lib/shared/hashes';
import type { TabMessage, TextRequest } from '../shared/protocol';
import { sameSelectedPaths } from '../shared/selectedPaths';
import { changesOf } from './tabState';
import type { Context } from './tabContext';
import type { TreePaths } from './treePaths';

export class DiffTexts {
  private readonly blobTexts = new BlobTexts();

  constructor(private readonly treePaths: TreePaths) {}

  async sendTexts(
    context: Context,
    { hash, diff, texts: asked }: Extract<TabMessage, { type: 'loadTexts' }>,
  ): Promise<void> {
    const { gitPath, root, tab } = context;
    const { area, path: selectedPath, paths: selectedPaths } = tab;
    const signal = AbortSignal.any([
      tab.loadingSelection.signal,
      tab.closed.signal,
    ]);
    const texts = uniqueTexts(asked);
    const fromDisk = (request: TextRequest) =>
      area !== 'staged' && request.side === workingTreeSide(hash);
    let read: (TextRequest & { readonly text: string | undefined })[];
    try {
      const blobs = await this.blobTexts.read(
        texts
          .filter((request) => !fromDisk(request) && isFullHash(request.blob))
          .map(({ blob }) => blob),
        (ids) => readBlobs(gitPath, root, ids, signal),
      );
      read = await Promise.all(
        texts.map(async (request) => {
          signal.throwIfAborted();
          if (!fromDisk(request)) {
            return {
              ...request,
              text: isFullHash(request.blob)
                ? blobs.get(request.blob)
                : undefined,
            };
          }
          const onDisk =
            (request.side === 'old'
              ? changesOf(tab).get(request.path)?.oldPath
              : undefined) ?? request.path;
          if (!(await this.treePaths.inWorkingTree(context, onDisk))) {
            return { ...request, text: undefined };
          }
          const file = await readFile(gitPath, root, undefined, onDisk, signal);
          return { ...request, text: file.binary ? undefined : file.content };
        }),
      );
    } catch (error) {
      if (signal.aborted) {
        return;
      }
      throw error;
    }
    if (
      !signal.aborted &&
      tab.hash === hash &&
      tab.area === area &&
      tab.path === selectedPath &&
      sameSelectedPaths(tab.paths, selectedPaths)
    ) {
      context.post({ type: 'texts', hash, diff, texts: read });
    }
  }

  async prefetchTexts(
    context: Context,
    hash: string,
    asked: readonly TextRequest[],
  ): Promise<void> {
    const { gitPath, root, tab } = context;
    const { prefetching } = tab;
    if (
      prefetching?.hash !== hash ||
      prefetching.controller.signal.aborted ||
      tab.closed.signal.aborted
    ) {
      return;
    }
    const signal = AbortSignal.any([
      prefetching.controller.signal,
      tab.closed.signal,
    ]);
    const texts = uniqueTexts(asked).filter(({ blob }) => isFullHash(blob));
    let blobs: Map<string, string>;
    try {
      blobs = await this.blobTexts.read(
        texts.map(({ blob }) => blob),
        (ids) => readBlobs(gitPath, root, ids, signal),
      );
    } catch (error) {
      if (signal.aborted) {
        return;
      }
      throw error;
    }
    if (
      !signal.aborted &&
      tab.prefetching === prefetching &&
      prefetching.hash === hash
    ) {
      context.post({
        type: 'prefetchedTexts',
        hash,
        texts: texts.map((request) => ({
          ...request,
          text: blobs.get(request.blob),
        })),
      });
    }
  }
}
