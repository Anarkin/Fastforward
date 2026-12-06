import type { BigIntStats } from '../../../lib/main/files';

export function stampOf(
  { size, mtimeNs, ctimeNs, ino }: BigIntStats,
  reverse: boolean,
): string {
  return `${size} ${mtimeNs} ${ctimeNs} ${ino}${reverse ? ' reverse' : ''}`;
}
