export interface Pool<Kept> {
  readonly taken: () => Kept;
  readonly givenBack: (kept: Kept) => void;
  readonly dispose: () => void;
}

export function poolOf<Kept>(
  make: () => Kept,
  rested: (kept: Kept) => void,
  dropped: (kept: Kept) => void,
): Pool<Kept> {
  let spare: Kept | undefined;
  let disposed = false;
  return {
    taken: () => {
      const kept = spare ?? make();
      spare = undefined;
      return kept;
    },
    givenBack: (kept) => {
      if (!disposed && spare === undefined) {
        rested(kept);
        spare = kept;
      } else {
        dropped(kept);
      }
    },
    dispose: () => {
      disposed = true;
      if (spare !== undefined) {
        const held = spare;
        spare = undefined;
        dropped(held);
      }
    },
  };
}
