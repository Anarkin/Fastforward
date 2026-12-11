export const onWayland = (
  environment: NodeJS.ProcessEnv,
  platformSwitch: string,
): boolean =>
  platformSwitch !== 'x11' &&
  (platformSwitch === 'wayland' ||
    (environment.WAYLAND_DISPLAY ?? '') !== '' ||
    environment.XDG_SESSION_TYPE === 'wayland');
