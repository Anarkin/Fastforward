import { DropdownIcon } from '../../../lib/page/icons';
import { tip } from '../../../lib/page/tips';
import { strings } from '../../../lib/shared/strings';
import { usePlacesOpen, usePlacesToggle } from './placesMenuShown';

export function PlacesButton() {
  const toggle = usePlacesToggle();
  const opened = usePlacesOpen();
  return (
    <button
      className={`nav-button menu-button-trigger labelled places-button${opened ? ' open' : ''}`}
      {...tip(strings.actions.places)}
      aria-haspopup="menu"
      aria-expanded={opened}
      onClick={(event) => toggle(event.currentTarget)}
    >
      <span className="menu-button-label">{strings.common.goToFace}</span>
      <DropdownIcon />
    </button>
  );
}
