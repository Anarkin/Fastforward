import type { ToHost } from '../shared/protocol';
import type {
  DropFiles,
  DropMessageOf,
  DropToolId,
  ToHostOf,
  ToolId,
  ToWebviewOfTool,
} from '../shared/tools';
import { pageViews, type PageViews, type ToolViews } from './toolViews';

interface ToolChannel<K extends ToolId> {
  readonly post: (message: ToHostOf<K>) => void;
  readonly listen: (
    handler: (message: ToWebviewOfTool<K>) => void,
  ) => () => void;
  readonly views: ToolViews;
}

interface DropToolChannel<K extends DropToolId> extends ToolChannel<K> {
  readonly dropFiles: (
    files: readonly File[],
    message: DropMessageOf<K>,
  ) => void;
}

export type ToolChannels = {
  readonly [K in ToolId]: K extends DropToolId
    ? DropToolChannel<K>
    : ToolChannel<K>;
};

type ToolListeners = {
  readonly [K in ToolId]: Set<(message: ToWebviewOfTool<K>) => void>;
};

function listening<M>(
  listeners: Set<(message: M) => void>,
  handler: (message: M) => void,
): () => void {
  listeners.add(handler);
  return () => {
    listeners.delete(handler);
  };
}

function deliver<K extends ToolId>(
  listeners: ToolListeners,
  tool: K,
  message: ToWebviewOfTool<K>,
): void {
  for (const listener of listeners[tool]) {
    listener(message);
  }
}

export function toolChannels(
  post: (message: ToHost) => void,
  dropFiles: DropFiles<File>,
): {
  readonly channels: ToolChannels;
  readonly deliver: <K extends ToolId>(
    tool: K,
    message: ToWebviewOfTool<K>,
  ) => void;
  readonly views: PageViews;
} {
  const listeners: ToolListeners = {
    terminal: new Set(),
    commander: new Set(),
    git: new Set(),
    viewer: new Set(),
    editor: new Set(),
    canvas: new Set(),
    http: new Set(),
    paint: new Set(),
    diff: new Set(),
    settings: new Set(),
  };
  const views = pageViews(post);
  const channels: ToolChannels = {
    terminal: {
      post: (message) => post({ type: 'tool', tool: 'terminal', message }),
      listen: (handler) => listening(listeners.terminal, handler),
      views: views.views,
    },
    commander: {
      post: (message) => post({ type: 'tool', tool: 'commander', message }),
      dropFiles: (files, message) => dropFiles(files, 'commander', message),
      listen: (handler) => listening(listeners.commander, handler),
      views: views.views,
    },
    git: {
      post: (message) => post({ type: 'tool', tool: 'git', message }),
      listen: (handler) => listening(listeners.git, handler),
      views: views.views,
    },
    viewer: {
      post: (message) => post({ type: 'tool', tool: 'viewer', message }),
      listen: (handler) => listening(listeners.viewer, handler),
      views: views.views,
    },
    editor: {
      post: (message) => post({ type: 'tool', tool: 'editor', message }),
      listen: (handler) => listening(listeners.editor, handler),
      views: views.views,
    },
    canvas: {
      post: (message) => post({ type: 'tool', tool: 'canvas', message }),
      dropFiles: (files, message) => dropFiles(files, 'canvas', message),
      listen: (handler) => listening(listeners.canvas, handler),
      views: views.views,
    },
    http: {
      post: (message) => post({ type: 'tool', tool: 'http', message }),
      listen: (handler) => listening(listeners.http, handler),
      views: views.views,
    },
    paint: {
      post: (message) => post({ type: 'tool', tool: 'paint', message }),
      listen: (handler) => listening(listeners.paint, handler),
      views: views.views,
    },
    diff: {
      post: (message) => post({ type: 'tool', tool: 'diff', message }),
      listen: (handler) => listening(listeners.diff, handler),
      views: views.views,
    },
    settings: {
      post: (message) => post({ type: 'tool', tool: 'settings', message }),
      listen: (handler) => listening(listeners.settings, handler),
      views: views.views,
    },
  };
  return {
    channels,
    deliver: (tool, message) => deliver(listeners, tool, message),
    views,
  };
}
