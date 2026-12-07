export function attachSeenProbe(
  element: HTMLElement,
  name: string,
  probe: ((...args: never[]) => unknown) | undefined,
): void {
  if (probe === undefined) {
    Reflect.deleteProperty(element, name);
  } else {
    Object.defineProperty(element, name, {
      value: probe,
      configurable: true,
      writable: true,
    });
  }
}
