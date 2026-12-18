import { CommanderTool } from '../../tools/commander/page/tool';
import { TerminalTool } from '../../tools/terminal/page/tool';
import { GitTool } from '../../tools/git/page/tool';
import { ViewerTool } from '../../tools/viewer/page/tool';
import { EditorTool } from '../../tools/editor/page/tool';
import { DiffTool } from '../../tools/diff/page/tool';
import { CanvasTool } from '../../tools/canvas/page/tool';
import { HttpTool } from '../../tools/http/page/tool';
import { PaintTool } from '../../tools/paint/page/tool';
import { SettingsTool } from '../../tools/settings/page/tool';
import { activeTabOf } from './selectors';
import { useShell, useShellActions } from './store';

export function ToolViews() {
  const active = useShell((state) => activeTabOf(state)?.tool);
  const { channels } = useShellActions();
  return (
    <>
      <TerminalTool
        active={active === 'terminal'}
        post={channels.terminal.post}
        listen={channels.terminal.listen}
        views={channels.terminal.views}
      />
      <CommanderTool
        active={active === 'commander'}
        post={channels.commander.post}
        listen={channels.commander.listen}
        dropFiles={channels.commander.dropFiles}
        views={channels.commander.views}
      />
      <GitTool
        active={active === 'git'}
        post={channels.git.post}
        listen={channels.git.listen}
        views={channels.git.views}
      />
      <ViewerTool
        active={active === 'viewer'}
        post={channels.viewer.post}
        listen={channels.viewer.listen}
        views={channels.viewer.views}
      />
      <EditorTool
        active={active === 'editor'}
        post={channels.editor.post}
        listen={channels.editor.listen}
        views={channels.editor.views}
      />
      <CanvasTool
        active={active === 'canvas'}
        post={channels.canvas.post}
        listen={channels.canvas.listen}
        dropFiles={channels.canvas.dropFiles}
        views={channels.canvas.views}
      />
      <HttpTool
        active={active === 'http'}
        post={channels.http.post}
        listen={channels.http.listen}
        views={channels.http.views}
      />
      <PaintTool
        active={active === 'paint'}
        post={channels.paint.post}
        listen={channels.paint.listen}
        views={channels.paint.views}
      />
      <DiffTool
        active={active === 'diff'}
        post={channels.diff.post}
        listen={channels.diff.listen}
        views={channels.diff.views}
      />
      <SettingsTool
        active={active === 'settings'}
        post={channels.settings.post}
        listen={channels.settings.listen}
        views={channels.settings.views}
      />
    </>
  );
}
