interface Launched {
  readonly firstWindow: () => Promise<{
    readonly waitForLoadState: (state: 'load') => Promise<void>;
  }>;
}

export function onceFirstLoaded(
  app: Launched,
  ask: () => Promise<unknown>,
): void {
  void app
    .firstWindow()
    .then((page) => page.waitForLoadState('load'))
    .then(ask)
    .catch(() => undefined);
}
