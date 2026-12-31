import { useMemo, useRef } from 'react';
import { followDrag } from '../../../lib/page/followDrag';
import { keymap } from '../../../lib/page/keymap';
import { Words } from '../../../lib/page/name';
import { tip } from '../../../lib/page/tips';
import { VirtualRows } from '../../../lib/page/virtualRows';
import { maxImageSize } from '../../../lib/shared/images';
import { clicked } from '../../../lib/shared/keymap';
import {
  namedFile,
  namedFolder,
  type Sentence,
} from '../../../lib/shared/sentences';
import { strings } from '../../../lib/shared/strings';
import { useShell } from '../../../shell/page/store';
import {
  formatFlagsSummary,
  type AttributePlanItem,
  type ChangeFileInfo,
  type ChangeTab,
  type DatePlanItem,
} from '../shared/changeFiles';
import { displayDateTextOf } from '../shared/dateParts';
import type { ImagePlanItem } from '../shared/imagePlan';
import { relativeDirOf, type RenamePlanItem } from '../shared/renamePlan';
import { shareOf } from './sideShare';
import { useCommander, useCommanderActions } from './store';

const initialListRect = { width: 600, height: 320 };

function RelativeName({
  relative,
  name,
  folder,
  platform,
}: {
  readonly relative: string;
  readonly name: string;
  readonly folder: boolean;
  readonly platform: string | undefined;
}) {
  const dir = relativeDirOf(relative, platform);
  const nameTip = tip(
    relative === ''
      ? undefined
      : [folder ? namedFolder(relative) : namedFile(relative)],
    { cut: true },
  );
  if (dir === '') {
    return (
      <span className="change-cell-name" {...nameTip}>
        {name}
      </span>
    );
  }
  const sep = platform === 'win32' && relative.includes('\\') ? '\\' : '/';
  return (
    <span className="change-cell-name" {...nameTip}>
      <span className="change-cell-dir">
        {dir}
        {sep}
      </span>
      {name}
    </span>
  );
}

function RenameTargetCell({
  item,
  folder,
  platform,
}: {
  readonly item: RenamePlanItem;
  readonly folder: boolean;
  readonly platform: string | undefined;
}) {
  const { commander } = strings;
  if (item.status === 'loadingMedia') {
    return (
      <span className="change-cell-unchanged">
        {commander.changeLoadingMedia}
      </span>
    );
  }
  if (item.status === 'missingMedia') {
    return (
      <span className="change-status-warning">
        {commander.changeMissingMedia}
      </span>
    );
  }
  if (item.status === 'missingDate') {
    return (
      <span className="change-status-warning">
        {commander.changeMissingDate}
      </span>
    );
  }
  if (item.status === 'badPattern') {
    return (
      <span className="change-status-error">{commander.changeBadPattern}</span>
    );
  }
  if (item.status === 'duplicate') {
    return (
      <span className="change-status-error">
        <RelativeName
          relative={item.newRelative}
          name={item.newName}
          folder={folder}
          platform={platform}
        />
        <span className="change-badge">{commander.changeDuplicateName}</span>
      </span>
    );
  }
  if (item.status === 'invalid') {
    return (
      <span className="change-status-error">
        <RelativeName
          relative={item.newRelative}
          name={item.newName}
          folder={folder}
          platform={platform}
        />
        {item.problem !== undefined && (
          <span className="change-badge">
            <Words>{item.problem}</Words>
          </span>
        )}
      </span>
    );
  }
  return (
    <span
      className={
        item.status === 'rename'
          ? 'change-cell-changed'
          : 'change-cell-unchanged'
      }
    >
      <RelativeName
        relative={item.newRelative}
        name={item.newName}
        folder={folder}
        platform={platform}
      />
    </span>
  );
}

function DateTargetCell({ item }: { readonly item: DatePlanItem }) {
  const { commander } = strings;
  if (item.status === 'loadingMedia') {
    return (
      <span className="change-cell-unchanged">
        {commander.changeLoadingMedia}
      </span>
    );
  }
  if (item.status === 'invalidDate') {
    return (
      <span className="change-status-error">{commander.changeInvalidDate}</span>
    );
  }
  if (item.status === 'missingSource') {
    return (
      <span className="change-status-warning">
        {commander.changeMissingSourceDate}
      </span>
    );
  }
  if (item.status === 'readOnlyMedia') {
    return item.newDate !== undefined ? (
      <span className="change-status-warning">
        <span>{displayDateTextOf(item.newDate)}</span>
        <span className="change-badge">{commander.changeReadOnlyMedia}</span>
      </span>
    ) : (
      <span className="change-status-warning">
        {commander.changeReadOnlyMediaSkipped}
      </span>
    );
  }
  if (item.status === 'noMediaSupport') {
    return item.newDate !== undefined ? (
      <span className="change-status-warning">
        <span>{displayDateTextOf(item.newDate)}</span>
        <span className="change-badge">{commander.changeNoMediaSupport}</span>
      </span>
    ) : (
      <span className="change-status-warning">
        {commander.changeNoMediaSupport}
      </span>
    );
  }
  if (item.newDate === undefined) {
    return (
      <span className="change-cell-unchanged">{commander.changeNoDate}</span>
    );
  }
  return (
    <span
      className={
        item.status === 'apply'
          ? 'change-cell-changed'
          : 'change-cell-unchanged'
      }
    >
      {displayDateTextOf(item.newDate)}
    </span>
  );
}

function AttributeTargetCell({
  item,
  platform,
}: {
  readonly item: AttributePlanItem;
  readonly platform: string | undefined;
}) {
  const { commander } = strings;
  const summary =
    formatFlagsSummary(item.next, platform) || strings.symbols.dash;
  if (!item.changed) {
    return (
      <span className="change-cell-unchanged">
        {commander.changeFlagSummaryUnchanged(summary)}
      </span>
    );
  }
  return <span className="change-cell-changed">{summary}</span>;
}

function ImageTargetCell({
  item,
  platform,
}: {
  readonly item: ImagePlanItem;
  readonly platform: string | undefined;
}) {
  const { commander } = strings;
  if (item.status === 'loading') {
    return (
      <span className="change-cell-unchanged">
        {commander.changeLoadingMedia}
      </span>
    );
  }
  if (item.status === 'folder') {
    return (
      <span className="change-cell-unchanged">
        {commander.changeImageFolder}
      </span>
    );
  }
  if (item.status === 'symlink') {
    return (
      <span className="change-status-warning">
        {commander.changeImageSymlink}
      </span>
    );
  }
  if (item.status === 'unsupported') {
    return (
      <span className="change-status-warning">
        {commander.changeImageUnsupported}
      </span>
    );
  }
  if (item.status === 'animated') {
    return (
      <span className="change-status-warning">
        {commander.changeImageAnimated}
      </span>
    );
  }
  if (item.status === 'tooLarge') {
    return (
      <span className="change-status-warning">
        {commander.changeImageTooLarge(maxImageSize / 1024 / 1024)}
      </span>
    );
  }
  if (item.status === 'invalidSize') {
    return (
      <span className="change-status-error">
        {commander.changeImageInvalidSize}
      </span>
    );
  }
  if (item.status === 'invalidSuffix') {
    return (
      <span className="change-status-error">
        {item.problem !== undefined ? (
          <Words>{item.problem}</Words>
        ) : (
          commander.changeImageInvalidSuffix
        )}
      </span>
    );
  }
  if (item.status === 'duplicate' || item.status === 'exists') {
    return (
      <span className="change-status-error">
        <RelativeName
          relative={item.targetRelative}
          name={item.targetName}
          folder={false}
          platform={platform}
        />
        <span className="change-badge">
          {item.status === 'duplicate'
            ? commander.changeImageDuplicate
            : commander.changeImageExists}
        </span>
      </span>
    );
  }
  if (item.status === 'unchanged' && item.targetSize !== undefined) {
    return (
      <span className="change-cell-unchanged">
        {commander.changeImageUnchanged(
          item.targetSize.width,
          item.targetSize.height,
        )}
      </span>
    );
  }
  if (item.targetSize === undefined || item.targetMime === undefined) {
    return null;
  }
  const detail = commander.changeImageTargetDetail(
    item.targetSize.width,
    item.targetSize.height,
    commander.changeImageMimeNames[item.targetMime],
    item.quality,
  );
  return (
    <span className="change-cell-changed">
      {!item.samePath && (
        <RelativeName
          relative={item.targetRelative}
          name={item.targetName}
          folder={false}
          platform={platform}
        />
      )}
      <span className={!item.samePath ? 'change-badge' : undefined}>
        {detail}
      </span>
    </span>
  );
}

function renameTargetTip(item: RenamePlanItem): Sentence | undefined {
  const { commander } = strings;
  switch (item.status) {
    case 'loadingMedia':
      return commander.changeLoadingMedia;
    case 'missingMedia':
      return commander.changeMissingMedia;
    case 'missingDate':
      return commander.changeMissingDate;
    case 'badPattern':
      return commander.changeBadPattern;
    case 'duplicate':
      return commander.changeDuplicateName;
    case 'invalid':
      return item.problem;
    case 'rename':
    case 'unchanged':
      return undefined;
    default:
      return item.status satisfies never;
  }
}

function dateTargetTip(item: DatePlanItem): string {
  const { commander } = strings;
  switch (item.status) {
    case 'loadingMedia':
      return commander.changeLoadingMedia;
    case 'invalidDate':
      return commander.changeInvalidDate;
    case 'missingSource':
      return commander.changeMissingSourceDate;
    case 'readOnlyMedia':
      return item.newDate !== undefined
        ? commander.changeDateReadOnlyMedia(displayDateTextOf(item.newDate))
        : commander.changeReadOnlyMediaSkipped;
    case 'noMediaSupport':
      return item.newDate !== undefined
        ? commander.changeDateNoMediaSupport(displayDateTextOf(item.newDate))
        : commander.changeNoMediaSupport;
    case 'apply':
    case 'unchanged':
      return item.newDate === undefined
        ? commander.changeNoDate
        : displayDateTextOf(item.newDate);
    default:
      return item.status satisfies never;
  }
}

function attributeTargetTip(
  item: AttributePlanItem,
  platform: string | undefined,
): string {
  const summary =
    formatFlagsSummary(item.next, platform) || strings.symbols.dash;
  return item.changed
    ? summary
    : strings.commander.changeFlagSummaryUnchanged(summary);
}

function imageTargetTip(item: ImagePlanItem): Sentence | undefined {
  const { commander } = strings;
  switch (item.status) {
    case 'loading':
      return commander.changeLoadingMedia;
    case 'folder':
      return commander.changeImageFolder;
    case 'symlink':
      return commander.changeImageSymlink;
    case 'unsupported':
      return commander.changeImageUnsupported;
    case 'animated':
      return commander.changeImageAnimated;
    case 'tooLarge':
      return commander.changeImageTooLarge(maxImageSize / 1024 / 1024);
    case 'invalidSize':
      return commander.changeImageInvalidSize;
    case 'invalidSuffix':
      return item.problem ?? commander.changeImageInvalidSuffix;
    case 'duplicate':
      return commander.changeImageDuplicate;
    case 'exists':
      return commander.changeImageExists;
    case 'unchanged':
      return item.targetSize === undefined
        ? undefined
        : commander.changeImageUnchanged(
            item.targetSize.width,
            item.targetSize.height,
          );
    case 'process':
    case 'reencode':
      return item.targetSize === undefined || item.targetMime === undefined
        ? undefined
        : commander.changeImageTargetDetail(
            item.targetSize.width,
            item.targetSize.height,
            commander.changeImageMimeNames[item.targetMime],
            item.quality,
          );
    default:
      return item.status satisfies never;
  }
}

export function ChangeFilesList({
  activeTab,
  items,
  renameItems,
  dateItems,
  attributeItems,
  imageItems,
  mediaLoading,
  disabled,
}: {
  readonly activeTab: ChangeTab;
  readonly items: readonly ChangeFileInfo[];
  readonly renameItems: readonly RenamePlanItem[];
  readonly dateItems: readonly DatePlanItem[];
  readonly attributeItems: readonly AttributePlanItem[];
  readonly imageItems: readonly ImagePlanItem[];
  readonly mediaLoading: boolean;
  readonly disabled: boolean;
}) {
  const tab = useCommander((state) => state.view.tab);
  const platform = useCommander((state) => state.view.platform);
  const share = useCommander(
    (state) =>
      (tab === undefined ? undefined : state.changeFiles.get(tab)?.share) ??
      0.5,
  );
  const selectedRelative = useCommander((state) =>
    tab === undefined
      ? undefined
      : state.changeFiles.get(tab)?.selectedRelative,
  );
  const sortBy = useCommander((state) =>
    tab === undefined ? 'none' : (state.changeFiles.get(tab)?.sortBy ?? 'none'),
  );
  const sortDescending = useCommander((state) =>
    tab === undefined
      ? false
      : (state.changeFiles.get(tab)?.sortDescending ?? false),
  );
  const scrolling = useShell((state) => state.scrolling);
  const {
    selectChangeItem,
    reorderChangeItem,
    sortChangeItems,
    setChangeShare,
  } = useCommanderActions();
  const containerRef = useRef<HTMLDivElement>(null);

  const indexMap = useMemo(
    () => new Map(items.map((item, index) => [item.relative, index])),
    [items],
  );
  const rows = useMemo(
    () => ({
      count: items.length,
      keyOf: (index: number) => items[index]?.relative ?? '',
      indexOf: (key: string) => indexMap.get(key) ?? -1,
    }),
    [items, indexMap],
  );

  const { commander } = strings;
  const gridStyle = {
    gridTemplateColumns: `minmax(0, ${share}fr) minmax(0, ${1 - share}fr)`,
  };
  const sortGlyph = ` ${sortDescending ? strings.symbols.descending : strings.symbols.ascending}`;

  const onDragSplitter = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!clicked(keymap.drag, event)) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const box = containerRef.current?.getBoundingClientRect();
    if (box === undefined) {
      return;
    }
    followDrag(
      window,
      (move: PointerEvent) =>
        setChangeShare(shareOf(move.clientX - box.left, box.width)),
      () => document.body.classList.remove('resizing'),
    );
    document.body.classList.add('resizing');
  };

  return (
    <div className="change-split" ref={containerRef}>
      <div className="change-split-header" style={gridStyle}>
        <div className="change-header-cell change-header-left">
          <button
            type="button"
            className="change-sort-button"
            disabled={disabled}
            {...tip(
              activeTab === 'rename'
                ? commander.changeCurrentName
                : commander.changeName,
              { at: 'below', cut: true },
            )}
            onClick={() => sortChangeItems('name')}
          >
            {activeTab === 'rename'
              ? commander.changeCurrentName
              : commander.changeName}
            {sortBy === 'name' ? sortGlyph : ''}
          </button>
          {(activeTab === 'dates' || activeTab === 'attributes') && (
            <button
              type="button"
              className="change-sort-button change-header-meta"
              disabled={disabled}
              onClick={() =>
                sortChangeItems(activeTab === 'dates' ? 'date' : 'flags')
              }
            >
              {activeTab === 'dates'
                ? commander.changeCurrentDate
                : commander.changeCurrentFlags}
              {(activeTab === 'dates' && sortBy === 'date') ||
              (activeTab === 'attributes' && sortBy === 'flags')
                ? sortGlyph
                : ''}
            </button>
          )}
          {activeTab === 'images' && (
            <span className="change-header-meta change-image-meta-group">
              <button
                type="button"
                className="change-sort-button change-image-size-col"
                disabled={disabled}
                onClick={() => sortChangeItems('size')}
              >
                {commander.changeCurrentImage}
                {sortBy === 'size' ? sortGlyph : ''}
              </button>
              <button
                type="button"
                className="change-sort-button change-image-dims-col"
                disabled={disabled}
                onClick={() => sortChangeItems('dimensions')}
              >
                {commander.changeCurrentDimensions}
                {sortBy === 'dimensions' ? sortGlyph : ''}
              </button>
            </span>
          )}
        </div>
        <div className="change-header-cell">
          <span>
            {activeTab === 'rename'
              ? commander.changeTargetName
              : activeTab === 'dates'
                ? commander.changeNewDate
                : activeTab === 'attributes'
                  ? commander.changeNewFlags
                  : commander.changeImageResult}
          </span>
          {mediaLoading && (
            <span className="change-loading-badge">
              {commander.changeLoadingMedia}
            </span>
          )}
        </div>
      </div>

      <div
        className="resizer"
        style={{
          left: `calc((100% - var(--scrollbar-across)) * ${share} - 3px)`,
        }}
        onPointerDown={onDragSplitter}
        onDoubleClick={() => setChangeShare(0.5)}
      />

      <div className="change-list-body">
        <VirtualRows
          rows={rows}
          selectedKey={selectedRelative}
          scrolling={scrolling}
          label={commander.changeFiles}
          initialRect={initialListRect}
          renderRow={(index) => {
            const file = items[index];
            if (file === undefined) {
              return null;
            }
            const selected = file.relative === selectedRelative;
            const renameItem = renameItems[index];
            const dateItem = dateItems[index];
            const attrItem = attributeItems[index];
            const imageItem = imageItems[index];
            const targetTip =
              activeTab === 'rename' && renameItem !== undefined
                ? renameTargetTip(renameItem)
                : activeTab === 'dates' && dateItem !== undefined
                  ? dateTargetTip(dateItem)
                  : activeTab === 'attributes' && attrItem !== undefined
                    ? attributeTargetTip(attrItem, platform)
                    : activeTab === 'images' && imageItem !== undefined
                      ? imageTargetTip(imageItem)
                      : undefined;
            return (
              <div
                className={`change-row${selected ? ' selected' : ''}`}
                style={gridStyle}
                onMouseDown={() => selectChangeItem(file.relative)}
              >
                <div className="change-cell change-cell-left">
                  {(activeTab === 'rename' || activeTab === 'dates') && (
                    <div className="change-order-buttons">
                      <button
                        type="button"
                        className="change-order-button"
                        disabled={disabled || index === 0}
                        aria-label={commander.changeMoveUp}
                        {...tip(commander.changeMoveUp)}
                        onClick={(event) => {
                          event.stopPropagation();
                          reorderChangeItem(index, index - 1);
                        }}
                      >
                        {strings.symbols.moveUp}
                      </button>
                      <button
                        type="button"
                        className="change-order-button"
                        disabled={disabled || index === items.length - 1}
                        aria-label={commander.changeMoveDown}
                        {...tip(commander.changeMoveDown)}
                        onClick={(event) => {
                          event.stopPropagation();
                          reorderChangeItem(index, index + 1);
                        }}
                      >
                        {strings.symbols.moveDown}
                      </button>
                    </div>
                  )}
                  <RelativeName
                    relative={file.relative}
                    name={file.name}
                    folder={file.folder}
                    platform={platform}
                  />
                  {activeTab === 'dates' && (
                    <span className="change-cell-meta">
                      {dateItem?.currentDate === undefined
                        ? commander.changeNoDate
                        : displayDateTextOf(dateItem.currentDate)}
                    </span>
                  )}
                  {activeTab === 'attributes' && (
                    <span className="change-cell-meta">
                      {formatFlagsSummary(file.flags, platform) ||
                        strings.symbols.dash}
                    </span>
                  )}
                  {activeTab === 'images' && (
                    <span className="change-cell-meta change-image-meta-group">
                      <span className="change-image-size-col">
                        {commander.changeImageBytes(file.size)}
                      </span>
                      <span className="change-image-dims-col">
                        {commander.changeImageDimensions(
                          imageItem?.sourceSize?.width,
                          imageItem?.sourceSize?.height,
                        )}
                      </span>
                    </span>
                  )}
                </div>
                <div className="change-cell" {...tip(targetTip, { cut: true })}>
                  {activeTab === 'rename' && renameItem !== undefined && (
                    <RenameTargetCell
                      item={renameItem}
                      folder={file.folder}
                      platform={platform}
                    />
                  )}
                  {activeTab === 'dates' && dateItem !== undefined && (
                    <DateTargetCell item={dateItem} />
                  )}
                  {activeTab === 'attributes' && attrItem !== undefined && (
                    <AttributeTargetCell item={attrItem} platform={platform} />
                  )}
                  {activeTab === 'images' && imageItem !== undefined && (
                    <ImageTargetCell item={imageItem} platform={platform} />
                  )}
                </div>
              </div>
            );
          }}
        />
      </div>
    </div>
  );
}
