const getMenu = 0x1e1;
const selectItem = 0x1e5;
const keyDown = 0x100;
const byPosition = 0x400;
const grayedOrDisabled = 0x3;
const messageOnly = -3;

export interface MenuItem {
  readonly text: string;
  readonly enabled: boolean;
}

export async function windowsMenus(): Promise<{
  readonly shown: () => unknown;
  readonly allShown: () => unknown[];
  readonly post: (window: unknown, message: number, w: number) => void;
  readonly itemsOf: (menuWindow: unknown) => MenuItem[];
  readonly choose: (menuWindow: unknown, index: number, key: number) => void;
  readonly threadWindow: () => unknown;
}> {
  const { default: koffi } = await import('koffi');
  const user32 = koffi.load('user32.dll');
  const findWindow = user32.func(
    'void *FindWindowExW(intptr_t parent, void *after, const char16_t *className, const char16_t *title)',
  );
  const visible = user32.func('int IsWindowVisible(void *window)');
  const className = user32.func(
    'int GetClassNameW(void *window, _Out_ char16_t *text, int maxCount)',
  );
  const postMessage = user32.func(
    'int PostMessageW(void *window, uint32_t message, uintptr_t w, intptr_t l)',
  );
  const sendMessage = user32.func(
    'intptr_t SendMessageW(void *window, uint32_t message, uintptr_t w, intptr_t l)',
  );
  const itemCount = user32.func('int GetMenuItemCount(intptr_t menu)');
  const itemText = user32.func(
    'int GetMenuStringW(intptr_t menu, uint32_t item, _Out_ char16_t *text, int length, uint32_t flags)',
  );
  const itemState = user32.func(
    'uint32_t GetMenuState(intptr_t menu, uint32_t item, uint32_t flags)',
  );
  const allShown = (): unknown[] => {
    const menus: unknown[] = [];
    for (
      let menu: unknown = findWindow(0, null, '#32768', null);
      menu !== null;
      menu = findWindow(0, menu, '#32768', null)
    ) {
      if (Number(visible(menu)) !== 0) {
        menus.push(menu);
      }
    }
    return menus;
  };
  return {
    shown: () => allShown()[0] ?? null,
    allShown,
    post: (window, message, w) => {
      postMessage(window, message, w, 0);
    },
    itemsOf: (menuWindow) => {
      const menu: unknown = sendMessage(menuWindow, getMenu, 0, 0);
      const count = Number(itemCount(menu));
      return Array.from({ length: Math.max(0, count) }, (_, index) => {
        const text = Buffer.alloc(512);
        itemText(menu, index, text, 256, byPosition);
        const read = text.toString('utf16le');
        const end = read.indexOf('\0');
        return {
          text: (end === -1 ? read : read.slice(0, end)).replaceAll('&', ''),
          enabled:
            (Number(itemState(menu, index, byPosition)) & grayedOrDisabled) ===
            0,
        };
      });
    },
    choose: (menuWindow, index, key) => {
      sendMessage(menuWindow, selectItem, index, 0);
      postMessage(menuWindow, keyDown, key, 0);
    },
    threadWindow: () => {
      const text = Buffer.alloc(512);
      for (
        let window: unknown = findWindow(messageOnly, null, null, null);
        window !== null;
        window = findWindow(messageOnly, window, null, null)
      ) {
        const length = Number(className(window, text, 256));
        if (length > 0) {
          const name = text.toString('utf16le', 0, length * 2);
          if (
            name === 'ShellMenuThreadWindow' ||
            name.startsWith('ShellMenuThreadWindow-')
          ) {
            return window;
          }
        }
      }
      return null;
    },
  };
}
