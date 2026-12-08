import type { Side } from '../shared/sides';
import { ShieldIcon } from '../../../lib/page/icons';
import { inFirstPart } from '../../../lib/page/pathLooks';
import { PathTitle } from '../../../lib/page/pathTitle';
import { tip } from '../../../lib/page/tips';
import { Toolbar } from '../../../lib/page/toolbar';
import { strings } from '../../../lib/shared/strings';
import { PathMenuButton } from '../../../shell/page/pathMenuButton';
import { BookmarkButton } from './bookmarkButton';
import { DriveButton } from './driveButton';
import { folderLooks } from './headerLooks';
import type { Row } from './listing';
import { PaneStatus } from './paneStatus';

export function PanePathBar({
  paneFolder,
  hidden,
  archive,
  flatShown,
  searchShown,
  duplicatesShown,
  elevated,
  onContextMenu,
  onOpenDrives,
}: {
  readonly paneFolder: string | undefined;
  readonly hidden: readonly boolean[] | undefined;
  readonly archive: string | undefined;
  readonly flatShown: boolean;
  readonly searchShown: boolean;
  readonly duplicatesShown: boolean;
  readonly elevated: boolean;
  readonly onContextMenu: (event: React.MouseEvent) => void;
  readonly onOpenDrives: () => void;
}) {
  return (
    <div
      className="path-row commander-path"
      onContextMenu={onContextMenu}
      onClick={(event) => {
        if (inFirstPart(event.currentTarget, event.target)) {
          onOpenDrives();
        }
      }}
    >
      <PathTitle
        path={paneFolder ?? ''}
        looks={folderLooks(hidden ?? [], archive)}
        flat={flatShown}
        search={searchShown}
        duplicates={duplicatesShown}
      />
      {elevated && (
        <span
          className="elevated-mark"
          {...tip(strings.commander.readAsAdministrator)}
        >
          <ShieldIcon />
        </span>
      )}
    </div>
  );
}

export function PaneRuler({
  tiled,
  tileWidth,
  thumbnailSize,
}: {
  readonly tiled: boolean;
  readonly tileWidth: number;
  readonly thumbnailSize: number;
}) {
  return tiled ? (
    <div
      className="row commander-row commander-tile commander-ruler"
      aria-hidden="true"
      style={{ width: tileWidth }}
    >
      <div className="commander-thumbnail" style={{ height: thumbnailSize }} />
      <div className="commander-tile-name" />
      <div className="commander-tile-size" />
      <div className="commander-tile-date" />
    </div>
  ) : (
    <div className="row commander-line commander-ruler" aria-hidden="true">
      <span className="commander-name" />
    </div>
  );
}

export function PaneToolbar({
  side,
  driveTrigger,
  bookmarkTrigger,
  onChosen,
  selected,
  paneFolder,
  archive,
}: {
  readonly side: Side;
  readonly driveTrigger: React.Ref<HTMLButtonElement>;
  readonly bookmarkTrigger: React.Ref<HTMLButtonElement>;
  readonly onChosen: () => void;
  readonly selected: Row | undefined;
  readonly paneFolder: string | undefined;
  readonly archive: string | undefined;
}) {
  return (
    <header className="column-title">
      <Toolbar className="column-start">
        <DriveButton side={side} trigger={driveTrigger} onChosen={onChosen} />
        <BookmarkButton
          side={side}
          trigger={bookmarkTrigger}
          onChosen={onChosen}
        />
      </Toolbar>
      <PaneStatus side={side} selected={selected} />
      {paneFolder !== undefined && (
        <Toolbar className="column-actions">
          <PathMenuButton path={archive ?? paneFolder} />
        </Toolbar>
      )}
    </header>
  );
}
