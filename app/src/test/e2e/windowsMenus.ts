export async function windowsMenus(): Promise<{
  readonly shown: () => unknown;
  readonly post: (window: unknown, message: number, w: number) => void;
}> {
  const { default: koffi } = await import('koffi');
  const user32 = koffi.load('user32.dll');
  const findWindow = user32.func(
    'void *FindWindowExW(void *parent, void *after, const char16_t *className, const char16_t *title)',
  );
  const visible = user32.func('bool IsWindowVisible(void *window)');
  const postMessage = user32.func(
    'bool PostMessageW(void *window, uint32_t message, uintptr_t w, intptr_t l)',
  );
  return {
    shown: () => {
      for (
        let menu: unknown = findWindow(null, null, '#32768', null);
        menu !== null;
        menu = findWindow(null, menu, '#32768', null)
      ) {
        if (visible(menu) === true) {
          return menu;
        }
      }
      return null;
    },
    post: (window, message, w) => {
      postMessage(window, message, w, 0);
    },
  };
}
