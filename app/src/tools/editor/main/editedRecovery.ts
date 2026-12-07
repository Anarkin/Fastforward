import type { RecoveryCopies } from '../../../lib/main/recoveryCopies';
import { EditedText, recoveredText } from './editedText';
import type { DecodedText } from './textCodec';

export const recoveryKey = (tab: string) => `editor ${tab}`;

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
  if (typeof copy !== 'object' || copy === null) {
    return { hasStamp: false, stamp: undefined };
  }
  const stamp: unknown = Reflect.get(copy, 'stamp');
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
  return recovered.changed() ? recovered : undefined;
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
