import { strings } from '../../../lib/shared/strings';
import { bullet, hinted, type ChipTexts } from '../../../lib/page/chipTexts';

export interface FileSizes {
  readonly old: number;
  readonly new: number;
}

export function diffStatus(
  sizes: FileSizes | undefined,
  lines: string | undefined,
): ChipTexts | undefined {
  const parts = [
    sizes === undefined
      ? undefined
      : hinted(
          strings.common.fromTo(
            strings.common.fileSize(sizes.old),
            strings.common.fileSize(sizes.new),
          ),
          strings.common.sizesHint,
        ),
    lines === undefined ? undefined : hinted(lines, strings.diff.linesHint),
  ].flatMap((part) => (part === undefined ? [] : [bullet, part]));
  return parts.length === 0 ? undefined : parts;
}
