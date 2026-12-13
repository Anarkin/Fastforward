import { tip } from '../../../lib/page/tips';
import type { Shape } from '../../../lib/shared/shapes';
import { strings } from '../../../lib/shared/strings';
import { Swatch } from './swatch';
import { itemsOf, textOf } from './values';

function usualText(shape: Shape, usual: unknown): string {
  const { on, off, empty, items } = strings.settingsTool;
  switch (shape.kind) {
    case 'flag':
      return usual === true ? on : off;
    case 'list': {
      const held = itemsOf(usual);
      if (held.length === 0) {
        return empty;
      }
      return shape.length === undefined
        ? items(held.length)
        : held.map(textOf).join(', ');
    }
    default:
      return textOf(usual) || empty;
  }
}

export function Usual({
  shape,
  usual,
  path,
}: {
  shape: Shape;
  usual: unknown;
  path: string;
}) {
  const text = usualText(shape, usual);
  return (
    <span className="setting-usual">
      {shape.kind === 'color' && <Swatch color={text} path={path} />}
      <span className="setting-usual-text" {...tip(text, { cut: true })}>
        {text}
      </span>
    </span>
  );
}
