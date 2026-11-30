export type RowSized = (index: number, height: number) => void;

export function sizeLater(
  sizes: readonly (readonly [index: number, height: number])[],
  sizedNow: () => RowSized | undefined,
): void {
  queueMicrotask(() => {
    const sized = sizedNow();
    if (sized !== undefined) {
      for (const [index, height] of sizes) {
        sized(index, height);
      }
    }
  });
}
