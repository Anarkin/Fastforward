import { findKeyDown } from '../../../lib/page/findKeys';
import { FloatingSearch } from '../../../lib/page/floatingSearch';
import { SearchBar } from '../../../lib/page/searchBar';
import { keyPressed } from '../../../lib/page/shortcuts';
import type { BoardFinder } from './boardFind';
import { canvasKeymap } from './keymap';

export function CanvasFindBar({ finder }: { finder: BoardFinder }) {
  const { finding, search, found, current, input, seek, step, close } = finder;
  if (!finding) {
    return null;
  }
  return (
    <FloatingSearch
      below
      onKeyDown={(event) => {
        if (keyPressed(canvasKeymap.stopFinding, event) !== undefined) {
          event.preventDefault();
          close();
        }
      }}
    >
      <SearchBar
        font="monospace"
        query={search.query}
        options={search.options}
        found={{
          current,
          matches: found.matches.length,
          capped: found.capped,
        }}
        input={input}
        onQuery={(query) => seek({ ...search, query })}
        onOptions={(options) => seek({ ...search, options })}
        onStep={step}
        onClose={close}
        onKeyDown={findKeyDown(canvasKeymap, step, close)}
      />
    </FloatingSearch>
  );
}
