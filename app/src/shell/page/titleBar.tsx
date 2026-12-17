import { useWindowTitle } from './windowTitle';
import { AppIcon } from './appIcon';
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
        <span className="title-bar-text">{title}</span>
        <WindowControls />
      </div>
    </header>
  );
}
