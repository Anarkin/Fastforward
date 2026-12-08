export const tileBytes = 20;

export const rectBytes = 12;

const tileShorts = tileBytes / 2;

const tileWords = tileBytes / 4;

const rectShorts = rectBytes / 2;

const rectWords = rectBytes / 4;

const minCoord = -32_768;

const maxCoord = 32_767;

const clampedCoord = (value: number): number =>
  Math.max(minCoord, Math.min(maxCoord, Math.trunc(value)));

const clampedSize = (value: number): number =>
  Math.max(0, Math.min(maxCoord, Math.trunc(value)));

function clampedSpan(
  start: number,
  length: number,
): readonly [start: number, length: number] {
  if (!Number.isFinite(start) || !Number.isFinite(length) || length <= 0) {
    return [0, 0];
  }
  const end = start + length;
  if (end <= minCoord || start >= maxCoord) {
    return [0, 0];
  }
  let from = clampedCoord(start);
  let to = clampedCoord(end);
  if (to <= from) {
    return [0, 0];
  }
  if (to - from > maxCoord) {
    if (to > 0) {
      from = to - maxCoord;
    } else {
      to = from + maxCoord;
    }
  }
  return [from, to - from];
}

function doubled(data: ArrayBuffer): ArrayBuffer {
  const grown = new ArrayBuffer(data.byteLength * 2);
  new Uint8Array(grown).set(new Uint8Array(data));
  return grown;
}

export interface KeptCells {
  readonly tiles: Uint8Array;
  readonly rects: Uint8Array;
}

export class CellFrame {
  private tileData = new ArrayBuffer(tileBytes * 8192);
  private tilePlaces = new Int16Array(this.tileData);
  private tileColors = new Uint32Array(this.tileData);
  private rectData = new ArrayBuffer(rectBytes * 2048);
  private rectPlaces = new Int16Array(this.rectData);
  private rectColors = new Uint32Array(this.rectData);
  tileCount = 0;
  rectCount = 0;
  missing = 0;

  get tiles(): ArrayBuffer {
    return this.tileData;
  }

  get rects(): ArrayBuffer {
    return this.rectData;
  }

  reset(): void {
    this.tileCount = 0;
    this.rectCount = 0;
    this.missing = 0;
  }

  tile(
    x: number,
    y: number,
    u: number,
    v: number,
    width: number,
    height: number,
    ground: number,
    ink = 0,
  ): void {
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      width <= 0 ||
      height <= 0 ||
      x < minCoord ||
      x > maxCoord ||
      y < minCoord ||
      y > maxCoord
    ) {
      return;
    }
    if ((this.tileCount + 1) * tileBytes > this.tileData.byteLength) {
      this.tileData = doubled(this.tileData);
      this.tilePlaces = new Int16Array(this.tileData);
      this.tileColors = new Uint32Array(this.tileData);
    }
    const at = this.tileCount * tileShorts;
    const places = this.tilePlaces;
    places[at] = clampedCoord(x);
    places[at + 1] = clampedCoord(y);
    places[at + 2] = clampedSize(u);
    places[at + 3] = clampedSize(v);
    places[at + 4] = clampedSize(width);
    places[at + 5] = clampedSize(height);
    const word = this.tileCount * tileWords;
    this.tileColors[word + 3] = ground;
    this.tileColors[word + 4] = ink;
    this.tileCount++;
  }

  tilesPlaced(): { x: number; y: number; u: number; v: number }[] {
    const places = this.tilePlaces;
    const placed: { x: number; y: number; u: number; v: number }[] = [];
    for (let tile = 0; tile < this.tileCount; tile++) {
      const at = tile * tileShorts;
      if (places[at + 4] > 0 && places[at + 5] > 0) {
        placed.push({
          x: places[at],
          y: places[at + 1],
          u: places[at + 2],
          v: places[at + 3],
        });
      }
    }
    return placed;
  }

  rectsPlaced(): {
    x: number;
    y: number;
    width: number;
    height: number;
    color: number;
  }[] {
    const places = this.rectPlaces;
    const colors = this.rectColors;
    return Array.from({ length: this.rectCount }, (_, rect) => {
      const at = rect * rectShorts;
      return {
        x: places[at],
        y: places[at + 1],
        width: places[at + 2],
        height: places[at + 3],
        color: colors[rect * rectWords + 2],
      };
    });
  }

  kept(tilesFrom: number, rectsFrom: number): KeptCells {
    return {
      tiles: new Uint8Array(
        this.tileData.slice(tilesFrom * tileBytes, this.tileCount * tileBytes),
      ),
      rects: new Uint8Array(
        this.rectData.slice(rectsFrom * rectBytes, this.rectCount * rectBytes),
      ),
    };
  }

  append({ tiles, rects }: KeptCells, right: number, down: number): void {
    while (
      this.tileCount * tileBytes + tiles.length >
      this.tileData.byteLength
    ) {
      this.tileData = doubled(this.tileData);
      this.tilePlaces = new Int16Array(this.tileData);
      this.tileColors = new Uint32Array(this.tileData);
    }
    while (
      this.rectCount * rectBytes + rects.length >
      this.rectData.byteLength
    ) {
      this.rectData = doubled(this.rectData);
      this.rectPlaces = new Int16Array(this.rectData);
      this.rectColors = new Uint32Array(this.rectData);
    }
    new Uint8Array(this.tileData).set(tiles, this.tileCount * tileBytes);
    new Uint8Array(this.rectData).set(rects, this.rectCount * rectBytes);
    const tileEnd = this.tileCount + tiles.length / tileBytes;
    const rectEnd = this.rectCount + rects.length / rectBytes;
    if (right !== 0 || down !== 0) {
      const tilePlaces = this.tilePlaces;
      for (
        let at = this.tileCount * tileShorts;
        at < tileEnd * tileShorts;
        at += tileShorts
      ) {
        const nextX = tilePlaces[at] + right;
        const nextY = tilePlaces[at + 1] + down;
        if (
          !Number.isFinite(nextX) ||
          !Number.isFinite(nextY) ||
          nextX < minCoord ||
          nextX > maxCoord ||
          nextY < minCoord ||
          nextY > maxCoord
        ) {
          tilePlaces[at] = 0;
          tilePlaces[at + 1] = 0;
          tilePlaces[at + 4] = 0;
          tilePlaces[at + 5] = 0;
        } else {
          tilePlaces[at] = nextX;
          tilePlaces[at + 1] = nextY;
        }
      }
      const rectPlaces = this.rectPlaces;
      for (
        let at = this.rectCount * rectShorts;
        at < rectEnd * rectShorts;
        at += rectShorts
      ) {
        const [x, width] = clampedSpan(
          rectPlaces[at] + right,
          rectPlaces[at + 2],
        );
        const [y, height] = clampedSpan(
          rectPlaces[at + 1] + down,
          rectPlaces[at + 3],
        );
        rectPlaces[at] = x;
        rectPlaces[at + 1] = y;
        rectPlaces[at + 2] = width;
        rectPlaces[at + 3] = height;
      }
    }
    this.tileCount = tileEnd;
    this.rectCount = rectEnd;
  }

  rect(
    x: number,
    y: number,
    width: number,
    height: number,
    color: number,
  ): number {
    if ((this.rectCount + 1) * rectBytes > this.rectData.byteLength) {
      this.rectData = doubled(this.rectData);
      this.rectPlaces = new Int16Array(this.rectData);
      this.rectColors = new Uint32Array(this.rectData);
    }
    this.rectAt(this.rectCount, x, y, width, height, color);
    return this.rectCount++;
  }

  rectAt(
    index: number,
    x: number,
    y: number,
    width: number,
    height: number,
    color: number,
  ): void {
    const at = index * rectShorts;
    const places = this.rectPlaces;
    const [left, spanWidth] = clampedSpan(x, width);
    const [top, spanHeight] = clampedSpan(y, height);
    places[at] = left;
    places[at + 1] = top;
    places[at + 2] = spanWidth;
    places[at + 3] = spanHeight;
    this.rectColors[index * rectWords + 2] = color;
  }
}
