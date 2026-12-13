import { drawnColor, isColor } from './colors';
import { useSettings } from './store';

export function Swatch({ color, path }: { color: string; path: string }) {
  const drawn = useSettings((state) =>
    drawnColor(color, path, state.listed?.settings ?? []),
  );
  return drawn !== undefined && isColor(drawn) ? (
    <span className="setting-swatch" style={{ background: drawn }} />
  ) : null;
}
