import type { Box } from '../shared/geometry';
import type { Sentence } from '../shared/sentences';
import { characterTip, tip, type TipOptions } from './tips';

export interface AnchorTipOptions extends TipOptions {
  readonly character?: boolean;
}

export class TipAnchor {
  private anchor: HTMLElement | undefined;
  private key: string | undefined;

  constructor(private readonly page: Document) {}

  at(
    place: string,
    said: Sentence | undefined,
    box: Box,
    options?: AnchorTipOptions,
  ): HTMLElement | undefined {
    const props = tip(said, options);
    if (props['data-tip'] === undefined) {
      this.clear();
      return undefined;
    }
    const character = options?.character === true;
    const key = JSON.stringify([place, props, character]);
    if (this.anchor === undefined || this.key !== key) {
      this.clear();
      const element = this.page.createElement('span');
      element.className = 'sign-tip';
      for (const [name, value] of Object.entries(props)) {
        if (typeof value === 'string') {
          element.setAttribute(name, value);
        }
      }
      if (character) {
        element.setAttribute(characterTip, '');
      }
      this.page.body.append(element);
      this.anchor = element;
      this.key = key;
    }
    const { style } = this.anchor;
    style.left = `${box.left}px`;
    style.top = `${box.top}px`;
    style.width = `${box.width}px`;
    style.height = `${box.height}px`;
    return this.anchor;
  }

  clear(): void {
    this.anchor?.remove();
    this.anchor = undefined;
    this.key = undefined;
  }
}
