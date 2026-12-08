import { tileBytes } from './cellFrame';

const tileWords = tileBytes / 4;

const inkOffset = 4;

export const opaqueTile = 1;

interface TileBatch {
  readonly ink: number;
  readonly first: number;
  readonly count: number;
}

interface TilePlan {
  readonly data: ArrayBuffer;
  readonly batches: readonly TileBatch[];
}

export class TileBatches {
  private scratch = new Uint32Array(0);

  plan(data: ArrayBuffer, count: number): TilePlan {
    if (count <= 0) {
      return { data, batches: [] };
    }
    const words = new Uint32Array(data, 0, count * tileWords);
    const firstInk = words[inkOffset] ?? 0;
    let uniform = true;
    for (let tile = 1; tile < count; tile++) {
      if (words[tile * tileWords + inkOffset] !== firstInk) {
        uniform = false;
        break;
      }
    }
    if (uniform) {
      return {
        data,
        batches: [{ ink: firstInk, first: 0, count }],
      };
    }
    const counts = new Map<number, number>();
    let multicolor = 0;
    let opaque = 0;
    for (let tile = 0; tile < count; tile++) {
      const ink = words[tile * tileWords + inkOffset] ?? 0;
      if (ink === 0) {
        multicolor++;
      } else if (ink === opaqueTile) {
        opaque++;
      } else {
        counts.set(ink, (counts.get(ink) ?? 0) + 1);
      }
    }
    const batches: TileBatch[] = [];
    const cursors = new Map<number, number>();
    let offset = 0;
    for (const [ink, amount] of counts) {
      batches.push({ ink, first: offset, count: amount });
      cursors.set(ink, offset);
      offset += amount;
    }
    if (multicolor > 0) {
      batches.push({ ink: 0, first: offset, count: multicolor });
      cursors.set(0, offset);
      offset += multicolor;
    }
    if (opaque > 0) {
      batches.push({ ink: opaqueTile, first: offset, count: opaque });
      cursors.set(opaqueTile, offset);
    }
    const needed = count * tileWords;
    if (this.scratch.length < needed) {
      const grown = Math.max(needed, this.scratch.length * 2, 1024 * tileWords);
      this.scratch = new Uint32Array(grown);
    }
    const { scratch } = this;
    for (let tile = 0; tile < count; tile++) {
      const from = tile * tileWords;
      const ink = words[from + inkOffset] ?? 0;
      const slot = cursors.get(ink) ?? 0;
      cursors.set(ink, slot + 1);
      const to = slot * tileWords;
      scratch[to] = words[from] ?? 0;
      scratch[to + 1] = words[from + 1] ?? 0;
      scratch[to + 2] = words[from + 2] ?? 0;
      scratch[to + 3] = words[from + 3] ?? 0;
      scratch[to + 4] = ink;
    }
    return { data: scratch.buffer, batches };
  }
}
