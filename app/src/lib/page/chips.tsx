import { Words } from './name';
import { tip } from './tips';
import { isBullet, isHinted, type ChipText, type ChipTexts } from './chipTexts';
import type { Sentence } from '../shared/sentences';
import { strings } from '../shared/strings';

const namesPath = (chip: Sentence) =>
  typeof chip !== 'string' &&
  chip.some((part) => typeof part !== 'string' && part.path !== undefined);

function Chip({ chip }: { chip: ChipText }) {
  if (isBullet(chip)) {
    return (
      <span className="nav-button chip bullet" aria-hidden="true">
        <span className="chip-text">{strings.common.bullet}</span>
      </span>
    );
  }
  const said = isHinted(chip) ? chip.said : chip;
  return (
    <span
      className={
        namesPath(said) ? 'nav-button chip path-chip' : 'nav-button chip'
      }
      {...tip(isHinted(chip) ? chip.hint : undefined)}
    >
      <span className="chip-text">
        {typeof said === 'string' ? said : <Words>{said}</Words>}
      </span>
    </span>
  );
}

export function Chips({ chips }: { chips: ChipTexts }) {
  return chips.map((chip, at) => <Chip key={at} chip={chip} />);
}
