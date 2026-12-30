import { useWindowTitle } from './windowTitle';
import { AppIcon } from './appIcon';
import { tip } from '../../lib/page/tips';
import { WindowControls } from './windowControls';

export function TitleBar({
  title,
  menu,
}: {
  title: string;
  menu?: React.ReactNode;
}) {
  useWindowTitle(title);
  return (
    <header className="title-bar">
      <div className="title-bar-content">
        <AppIcon />
        {menu}
        <span className="title-bar-text" {...tip(title, { cut: true })}>
          {title}
        </span>
        <WindowControls />
      </div>
    </header>
  );
}
