import { pathToFileURL } from 'node:url';
import { net, protocol } from 'electron';
import type { Settings } from '../shell/main/settings';
import { appScheme } from './files';
import { appRoutes, staticAppRoutes, type RoutedTools } from './appRoutes';

export function serveApp(
  dist: string,
  settings: () => Settings,
  tools: Promise<RoutedTools>,
  target: Pick<typeof protocol, 'handle'> = protocol,
): void {
  target.handle(
    appScheme,
    appRoutes(dist, settings, tools, (file) =>
      net.fetch(pathToFileURL(file).toString()),
    ),
  );
}

export function serveStaticApp(
  dist: string,
  settings: () => Settings,
  target: Pick<typeof protocol, 'handle'> = protocol,
): void {
  target.handle(
    appScheme,
    staticAppRoutes(dist, settings, (file) =>
      net.fetch(pathToFileURL(file).toString()),
    ),
  );
}
