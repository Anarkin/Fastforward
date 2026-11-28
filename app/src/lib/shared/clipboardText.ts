import { strings } from './strings';

export function clipboardText(
  text: string,
  platform: string | undefined,
): string {
  return platform === 'win32'
    ? text.replaceAll('\0', strings.symbols.nul)
    : text;
}
