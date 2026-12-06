import type { Page } from 'playwright-core';

interface Point {
  readonly x: number;
  readonly y: number;
}

async function pressedTold<T>(
  page: Page,
  selector: string,
  at: Point,
  rested: () => Promise<T>,
) {
  const scroller = page.locator(selector).first();
  const before = await scroller.evaluate((element, point) => {
    const told: [string, number, number][] = [];
    const started = performance.now();
    const tell = (what: string) => () =>
      told.push([
        what,
        Math.round(performance.now() - started),
        element.scrollTop,
      ]);
    const scrolled = tell('scroll');
    const pressed = (event: Event) => {
      const target = event.target;
      told.push([
        `press on ${target instanceof Element ? target.className : 'nothing'}`,
        Math.round(performance.now() - started),
        element.scrollTop,
      ]);
    };
    element.addEventListener('scroll', scrolled, { passive: true });
    document.addEventListener('pointerdown', pressed, { capture: true });
    Reflect.set(element, 'toldScrolls', () => {
      element.removeEventListener('scroll', scrolled);
      document.removeEventListener('pointerdown', pressed, { capture: true });
      return told;
    });
    return {
      top: element.scrollTop,
      end: element.scrollHeight - element.clientHeight,
      under: document.elementFromPoint(point.x, point.y)?.className,
    };
  }, at);
  await page.mouse.click(at.x, at.y);
  const shown = await rested();
  const after = await scroller.evaluate((element) => {
    const ended: unknown = Reflect.get(element, 'toldScrolls');
    return {
      top: element.scrollTop,
      told:
        typeof ended === 'function' ? Reflect.apply(ended, element, []) : [],
    };
  });
  return { shown, told: { before, after } };
}

export function pressesTold<Name extends string, T>(
  pageOf: () => Page,
  views: Readonly<Record<Name, { readonly vertical: string }>>,
  rested: (name: Name) => Promise<T>,
) {
  let told: Record<string, unknown> = {};
  return {
    press: async (name: Name, at: Point): Promise<T> => {
      const pressed = await pressedTold(
        pageOf(),
        views[name].vertical,
        at,
        () => rested(name),
      );
      told[`${name} at ${Math.round(at.y)}`] = pressed.told;
      return pressed.shown;
    },
    told: () => {
      const all = told;
      told = {};
      return all;
    },
  };
}
