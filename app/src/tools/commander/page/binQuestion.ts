import { labeled, type Line } from '../../../lib/shared/sentences';
import { strings } from '../../../lib/shared/strings';
import type { BinSummary } from '../shared/bin';

export function emptyBinQuestion(
  summary: BinSummary,
  platform: string | undefined,
): {
  readonly title: string;
  readonly message: string;
  readonly lines: readonly Line[];
  readonly confirm: string;
} {
  const { commander } = strings;
  const lines: Line[] = [];
  if (summary.volumes.length === 0) {
    lines.push({
      text: commander.emptyBinDetails(summary.items, summary.bytes),
    });
  } else {
    let listedItems = 0;
    let listedBytes = 0;
    let allVolumeBytesKnown = true;
    for (const volume of summary.volumes) {
      lines.push(
        labeled(volume.location, {
          text: commander.emptyBinDetails(volume.items, volume.bytes),
        }),
      );
      listedItems += volume.items;
      if (volume.bytes === undefined) {
        allVolumeBytesKnown = false;
      } else {
        listedBytes += volume.bytes;
      }
    }
    const otherItems = summary.items - listedItems;
    if (otherItems > 0) {
      const otherBytes =
        summary.bytes !== undefined && allVolumeBytesKnown
          ? Math.max(0, summary.bytes - listedBytes)
          : undefined;
      lines.push(
        labeled(commander.emptyBinOther, {
          text: commander.emptyBinDetails(otherItems, otherBytes),
        }),
      );
    }
    if (lines.length > 1) {
      const totalItems = Math.max(summary.items, listedItems);
      const totalBytes =
        summary.bytes !== undefined && allVolumeBytesKnown
          ? Math.max(summary.bytes, listedBytes)
          : summary.bytes;
      lines.push(
        labeled(commander.emptyBinTotal, {
          text: commander.emptyBinDetails(totalItems, totalBytes),
        }),
      );
    }
  }
  return {
    title: commander.emptyBinTitle(platform),
    message: commander.emptyBinMessage(platform),
    lines,
    confirm: commander.emptyBinConfirm(platform),
  };
}
