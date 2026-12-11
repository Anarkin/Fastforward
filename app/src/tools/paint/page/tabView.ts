import { focusSchema, type KeptFocus } from '../../../lib/page/viewFocus';
import { count, optional, record } from '../../../lib/shared/schema';

interface KeptScroll {
  readonly top: number;
  readonly left: number;
}

export interface TabView {
  readonly scroll?: KeptScroll | undefined;
  readonly scale?: number | undefined;
  readonly focus?: KeptFocus | undefined;
}

const offset = count();

export const viewSchema = record({
  scroll: optional(
    record({
      top: offset,
      left: offset,
    }),
  ),
  scale: optional(count({ min: 0.1, max: 16 })),
  focus: optional(focusSchema),
});
