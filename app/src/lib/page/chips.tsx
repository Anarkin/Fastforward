import { Words } from './name';
import { tip } from './tips';
import { isHinted, type ChipText, type ChipTexts } from './chipTexts';
import type { Sentence } from '../shared/sentences';

const namesPath = (chip: Sentence) =>
  typeof chip !== 'string' &&
  chip.some((part) => typeof part !== 'string' && part.path !== undefined);

function Chip({ chip }: { chip: ChipText }) {
  const said = isHinted(chip) ? chip.said : chip;
  const isPath = namesPath(said);
  return (
    <span
      className={isPath ? 'nav-button chip path-chip' : 'nav-button chip'}
      {...(isHinted(chip)
        ? tip(chip.hint)
        : isPath
          ? tip(said, { cut: true })
          : {})}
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
