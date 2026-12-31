import type { RecoveryCopies } from '../../../lib/main/recoveryCopies';
import { ownPropertyOf } from '../../../lib/shared/objects';
import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import { maxKeptState, type EndingSource } from '../shared/protocol';
import { EditedText, recoveredText } from './editedText';
import type { Read } from './editingLoad';
import type { DecodedText } from './textCodec';

export const recoveryKey = (tab: string) => `editor ${tab}`;

export interface Opened {
  readonly file: string;
  readonly readOnly: boolean;
  read: Read;
  gone?: Pick<Read, 'stamp' | 'size'> | undefined;
  chosen?: TextEncoding | undefined;
  endings?: readonly EndingSource[] | undefined;
  changed: boolean;
  outside: boolean;
  untold: boolean;
  saving: boolean;
  kept?:
    | {
        readonly version: number;
        readonly generation: number;
        readonly state: string;
      }
    | undefined;
  recovered?: boolean | undefined;
  droppedRecovery?: boolean | undefined;
  savingOver?: { readonly stamp: string | undefined } | undefined;
  stop: () => void;
}

const noWatching = () => {};

export function openedFromRead({
  recovery,
  tab,
  file,
  read,
  readOnly,
  chosen,
  active,
  nextGeneration,
}: {
  readonly recovery: RecoveryCopies | undefined;
  readonly tab: string;
  readonly file: string;
  readonly read: Read;
  readonly readOnly: boolean;
  readonly chosen: TextEncoding | undefined;
  readonly active: boolean;
  readonly nextGeneration: () => number;
}): Opened {
  const hadRecovered =
    active && read.text !== undefined && hasRecoveredCopy(recovery, tab, file);
  const recovered = active
    ? recoveredOf(recovery, tab, file, read.text)
    : undefined;
  const stamp = recovered?.hasStamp === true ? recovered.stamp : read.stamp;
  const outside =
    recovered !== undefined &&
    recovered.hasStamp &&
    recovered.stamp !== read.stamp;
  const finalRead =
    recovered === undefined ? read : { ...read, text: recovered.text, stamp };
  if (active && finalRead.text !== undefined) {
    finalRead.text.generation = nextGeneration();
  }
  return {
    file,
    readOnly,
    read: finalRead,
    ...(chosen !== undefined && { chosen }),
    changed: recovered !== undefined,
    outside,
    untold: outside,
    saving: false,
    stop: noWatching,
    ...(recovered !== undefined && { recovered: true }),
    ...(hadRecovered && recovered === undefined && { droppedRecovery: true }),
  };
}

export function isGone(opened: Opened, read: Read): boolean {
  return (
    read.made &&
    opened.read.text !== undefined &&
    (!opened.read.made || opened.gone !== undefined)
  );
}

export function markGone(opened: Opened, outside = false): void {
  const { stamp, size } = opened.read;
  opened.gone = { stamp, ...(size !== undefined && { size }) };
  opened.read = { ...opened.read, made: true, size: 0, stamp: undefined };
  opened.outside = outside;
}

export function markBack(opened: Opened, gone: Pick<Read, 'stamp' | 'size'>) {
  opened.gone = undefined;
  opened.outside = false;
  opened.untold = false;
  opened.savingOver = undefined;
  opened.read = { ...opened.read, ...gone, made: false };
}

export function markReloaded(
  opened: Opened,
  read: Read,
  chosen: TextEncoding | undefined,
): void {
  opened.gone = undefined;
  opened.read = read;
  opened.chosen = chosen;
  opened.outside = false;
  opened.untold = false;
  opened.kept = undefined;
  opened.savingOver = undefined;
  opened.changed = false;
}

export function markOther(opened: Opened): boolean {
  if (opened.gone === undefined) {
    return false;
  }
  const { stamp } = opened.gone;
  opened.gone = undefined;
  opened.read = { ...opened.read, stamp, made: false };
  return true;
}

export interface RecoveredCopy {
  readonly text: EditedText;
  readonly hasStamp: boolean;
  readonly stamp: string | undefined;
}

export function hasRecoveredCopy(
  recovery: RecoveryCopies | undefined,
  tab: string,
  file: string,
): boolean {
  return recoveredText(recovery?.peek(recoveryKey(tab)), file) !== undefined;
}

function stampIn(copy: unknown): {
  readonly hasStamp: boolean;
  readonly stamp: string | undefined;
} {
  const stamp = ownPropertyOf(copy, 'stamp');
  if (stamp === null) {
    return { hasStamp: true, stamp: undefined };
  }
  if (typeof stamp === 'string') {
    return { hasStamp: true, stamp };
  }
  return { hasStamp: false, stamp: undefined };
}

export function recoveredOf(
  recovery: RecoveryCopies | undefined,
  tab: string,
  file: string,
  onDisk: EditedText | undefined,
): RecoveredCopy | undefined {
  if (onDisk === undefined) {
    return undefined;
  }
  const copy = recovery?.take(recoveryKey(tab));
  if (copy === undefined) {
    return undefined;
  }
  const recovered = changedFrom(onDisk, recoveredText(copy, file));
  if (recovered === undefined) {
    recovery?.drop(recoveryKey(tab));
    return undefined;
  }
  return { text: recovered, ...stampIn(copy) };
}

function changedFrom(
  onDisk: EditedText,
  decoded: DecodedText | undefined,
): EditedText | undefined {
  if (decoded === undefined) {
    return undefined;
  }
  const recovered = new EditedText(
    decoded,
    decoded.ending,
    onDisk.version,
    onDisk.generation,
  );
  recovered.saved(onDisk.checkpoint());
  if (!recovered.changed()) {
    return undefined;
  }
  recovered.seedSinceSaved(onDisk.shown().text);
  return recovered;
}

export function keepCopy(
  recovery: RecoveryCopies | undefined,
  tab: string,
  file: string,
  text: EditedText,
  stamp: string | undefined,
): void {
  recovery?.keep(recoveryKey(tab), () => ({
    file,
    ...text.shown(),
    stamp: stamp ?? null,
  }));
}

export function keepOrDrop(
  recovery: RecoveryCopies | undefined,
  tab: string,
  { file, read, changed, gone, readOnly }: Opened,
): void {
  if (read.text !== undefined && (changed || (gone && !readOnly))) {
    keepCopy(recovery, tab, file, read.text, read.stamp);
  } else {
    recovery?.drop(recoveryKey(tab));
  }
}

export function keepEditState(
  opened: Opened,
  text: EditedText,
  {
    version,
    generation = 0,
    state,
  }: {
    readonly version: number;
    readonly generation?: number | undefined;
    readonly state: unknown;
  },
): void {
  if (
    version === text.version &&
    generation === text.generation &&
    typeof state === 'string' &&
    state.length <= maxKeptState
  ) {
    opened.kept = { version, generation, state };
  }
}
