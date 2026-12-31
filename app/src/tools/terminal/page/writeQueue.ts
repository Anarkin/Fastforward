const writeChunkSize = 1_000_000;

function writeChunks(data: string): string[] {
  if (data.length <= writeChunkSize) {
    return [data];
  }
  const chunks: string[] = [];
  let offset = 0;
  while (offset < data.length) {
    let end = Math.min(offset + writeChunkSize, data.length);
    if (end < data.length) {
      const code = data.charCodeAt(end - 1);
      if (code >= 0xd800 && code <= 0xdbff) {
        end += 1;
      }
    }
    chunks.push(data.slice(offset, end));
    offset = end;
  }
  return chunks;
}

export class TerminalWriteQueue {
  private generation = 0;
  private writing = false;
  private disposed = false;
  private readonly pending: {
    readonly data: string;
    readonly onDone?: () => void;
  }[] = [];

  constructor(
    private readonly write: (data: string, callback: () => void) => void,
  ) {}

  reset(): void {
    this.generation += 1;
    this.writing = false;
    this.pending.length = 0;
  }

  dispose(): void {
    this.disposed = true;
    this.reset();
  }

  enqueue(data: string, onDone?: () => void): void {
    const chunks = writeChunks(data);
    for (let index = 0; index < chunks.length; index++) {
      const chunk = chunks[index];
      if (chunk === undefined) {
        continue;
      }
      const isLast = index === chunks.length - 1;
      this.pending.push({
        data: chunk,
        ...(isLast && onDone !== undefined && { onDone }),
      });
    }
    if (!this.writing) {
      this.drain();
    }
  }

  private drain(): void {
    if (this.disposed) {
      this.writing = false;
      this.pending.length = 0;
      return;
    }
    const next = this.pending.shift();
    if (next === undefined) {
      this.writing = false;
      return;
    }
    this.writing = true;
    const generation = this.generation;
    this.write(next.data, () => {
      if (this.disposed || generation !== this.generation) {
        return;
      }
      next.onDone?.();
      this.drain();
    });
  }
}
