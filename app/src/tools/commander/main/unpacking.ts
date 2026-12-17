import { messageOf } from '../../../lib/shared/errors';
import * as path from 'node:path';
import { strings } from '../../../lib/shared/strings';
import type { Sentence } from '../../../lib/shared/sentences';
import type { TransferEvent } from './transferProtocol';
import type { ConnectTransfer } from './transfers';
import { itemsAt, itemsNamed } from './archiveFiles';
import type { ArchiveAccess, OpenedArchive } from './archives';
import type { ArchiveBranch } from './archiveTree';
import { movedOut, presentIn, type Present } from './movedOut';
import { removed as removeWork } from './workFolders';

interface Moving {
  readonly roots: readonly ArchiveBranch[];
  readonly platform: NodeJS.Platform;
}

export interface Unpacking {
  readonly archives: ArchiveAccess;
  readonly archive: OpenedArchive;
  readonly paths: readonly string[];
  readonly depth: number;
  readonly withoutFolders: boolean;
  readonly extractedPaths?: readonly (readonly string[])[];
  readonly files: number;
  readonly bytes: number;
  readonly moving?: Moving;
}

type Done = Extract<TransferEvent, { readonly type: 'done' }>;

export function unpackingFirst(
  {
    archives,
    archive,
    paths,
    depth,
    withoutFolders,
    extractedPaths,
    files,
    bytes,
    moving,
  }: Unpacking,
  connect: ConnectTransfer,
): ConnectTransfer {
  return (listener) => {
    const aborting = new AbortController();
    const name = path.basename(archive.file);
    let inner: ReturnType<ConnectTransfer> | undefined;
    let staging: string | undefined;
    let extracting: Promise<void> | undefined;
    let removing: Promise<void> | undefined;
    let removingStaging: Promise<void> | undefined;
    let deleting = false;
    let ended = false;
    const closed = Promise.withResolvers<void>();
    const finishClosed = () => {
      closed.resolve(undefined);
    };
    const removeStaging = (): Promise<void> => {
      if (removingStaging === undefined && staging !== undefined) {
        const folder = staging;
        staging = undefined;
        removingStaging = removeWork(folder).catch(() => undefined);
      }
      return removingStaging ?? Promise.resolve();
    };
    const end = (event: TransferEvent) => {
      if (!ended) {
        ended = true;
        void removeStaging();
        listener.event(event);
      }
    };
    const warn = (reason: Sentence) => {
      if (!ended) {
        listener.event({ type: 'warned', reason });
      }
    };
    const fail = (reason: Sentence) => {
      listener.event({ type: 'failed', name, reason });
      end({ type: 'done', stopped: false });
    };
    const deleteMoved = async (
      done: Done,
      { roots, platform }: Moving,
      folder: string,
      before: Present,
    ) => {
      const { paths: moved, unmatched } = movedOut(
        roots,
        before,
        await presentIn(folder, platform),
        withoutFolders,
        platform,
      );
      if (unmatched > 0) {
        warn(strings.commander.keptUnmatched(archive.file, unmatched));
      }
      if (moved.length === 0) {
        end(done);
        return;
      }
      const removed = await archives.remove(archive, moved, {
        signal: aborting.signal,
        onProgress: ({ percent }) => {
          if (!ended) {
            listener.event({
              type: 'progress',
              progress: {
                files,
                totalFiles: files,
                bytes: Math.round((bytes * percent) / 100),
                totalBytes: bytes,
                current: archive.file,
                deleting: true,
              },
            });
          }
        },
      });
      if (aborting.signal.aborted) {
        end({ type: 'done', stopped: true });
        return;
      }
      if (removed.kind === 'refused') {
        warn(strings.commander.movedOutKept(archive.file, removed.reason));
      } else if (removed.warning !== undefined) {
        warn(strings.commander.movedOutWarned(archive.file, removed.warning));
      }
      end(done);
    };
    const finished = (
      done: Done,
      folder: string,
      before: Present | undefined,
    ) => {
      if (aborting.signal.aborted) {
        end({ type: 'done', stopped: true });
        return;
      }
      if (
        moving === undefined ||
        before === undefined ||
        done.stopped ||
        done.error !== undefined
      ) {
        end(done);
        return;
      }
      deleting = true;
      inner?.dispose();
      removing = deleteMoved(done, moving, folder, before).catch(
        (error: unknown) => {
          if (aborting.signal.aborted) {
            end({ type: 'done', stopped: true });
          } else {
            warn(
              strings.commander.movedOutKept(archive.file, messageOf(error)),
            );
            end(done);
          }
        },
      );
    };
    const begin = async (target: string) => {
      const extracted = await archives.extract(archive, paths, {
        signal: aborting.signal,
        withoutFolders,
        onProgress: (progress) =>
          listener.event({
            type: 'progress',
            progress: {
              files: progress.files,
              totalFiles: files,
              bytes: Math.round((bytes * progress.percent) / 100),
              totalBytes: bytes,
              ...(progress.current !== undefined && {
                current: progress.current,
              }),
            },
          }),
      });
      if (extracted.kind === 'extracted') {
        staging = extracted.folder;
      }
      if (aborting.signal.aborted) {
        end({ type: 'done', stopped: true });
        return;
      }
      if (extracted.kind === 'refused') {
        if (extracted.needsPassword === true) {
          archives.usePassword(archive.file, undefined);
        }
        fail(extracted.reason);
        return;
      }
      const folder = extracted.folder;
      const before =
        moving === undefined
          ? undefined
          : await presentIn(folder, moving.platform);
      const leftOut: string[] = [];
      const leave = (item: string) => leftOut.push(item);
      const sources =
        extractedPaths !== undefined
          ? await itemsNamed(folder, extractedPaths, leave)
          : await itemsAt(folder, withoutFolders ? 0 : depth, leave);
      if (aborting.signal.aborted) {
        end({ type: 'done', stopped: true });
        return;
      }
      if (sources.length === 0) {
        fail(
          leftOut.length > 0
            ? strings.commander.unsafeLeftOut(leftOut)
            : strings.commander.nothingTakenOut,
        );
        return;
      }
      if (leftOut.length > 0) {
        warn(strings.commander.unsafeLeftOut(leftOut));
      }
      inner = connect({
        event: (event) =>
          event.type === 'done'
            ? finished(event, folder, before)
            : listener.event(event),
        stopped: (code) => {
          if (!deleting) {
            void removeStaging().finally(finishClosed);
            listener.stopped(code);
          }
        },
      });
      inner.send({ type: 'start', plan: { sources, target, move: true } });
    };
    return {
      send: (command) => {
        if (deleting) {
          if (command.type === 'stop') {
            aborting.abort();
          }
        } else if (inner !== undefined) {
          inner.send(command);
        } else if (command.type === 'start') {
          extracting = begin(command.plan.target).catch((error: unknown) => {
            if (aborting.signal.aborted) {
              end({ type: 'done', stopped: true });
            } else {
              fail(messageOf(error));
            }
          });
        } else if (command.type === 'stop') {
          aborting.abort();
        }
      },
      ended: closed.promise,
      dispose: () => {
        aborting.abort();
        const current = inner;
        current?.dispose();
        void Promise.allSettled([
          extracting ?? Promise.resolve(),
          current?.ended ?? Promise.resolve(),
        ])
          .then(() => removing ?? Promise.resolve())
          .catch(() => undefined)
          .then(() => removeStaging())
          .finally(finishClosed);
      },
    };
  };
}
