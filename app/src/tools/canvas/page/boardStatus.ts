import { strings } from '../../../lib/shared/strings';
import type { ChipTexts } from '../../../lib/page/chipTexts';

export function boardStatus(
  board:
    | { readonly nodes: readonly unknown[]; readonly edges: readonly unknown[] }
    | undefined,
): ChipTexts | undefined {
  return board === undefined
    ? undefined
    : [
        strings.canvas.nodesCounted(board.nodes.length),
        strings.canvas.edgesCounted(board.edges.length),
      ];
}
