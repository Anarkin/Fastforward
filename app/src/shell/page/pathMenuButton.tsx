import { MoreIcon } from '../../lib/page/icons';
import { labelTip } from '../../lib/page/tips';
import { strings } from '../../lib/shared/strings';
import { useShellActions } from './store';

export function PathMenuButton({ path }: { readonly path?: string }) {
  const { openIn } = useShellActions();
  return (
    <button
      className="nav-button path-menu-button"
      {...labelTip(strings.actions.openIn)}
      onClick={() => openIn(path)}
    >
      <MoreIcon />
    </button>
  );
}
