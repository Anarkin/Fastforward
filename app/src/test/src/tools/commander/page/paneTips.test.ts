import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { formatDate } from '../../../../../lib/page/dates';
import { noFileColors } from '../../../../../lib/page/fileColors';
import { noFilter } from '../../../../../lib/shared/filter';
import { namedFile, namedFolder } from '../../../../../lib/shared/sentences';
import { strings } from '../../../../../lib/shared/strings';
import { formatSize } from '../../../../../tools/commander/page/format';
import type {
  Located,
  ScrolledList,
} from '../../../../../tools/commander/page/linePlaces';
import type { PointerPlaces } from '../../../../../tools/commander/page/lineSight';
import type { PaneItemProps } from '../../../../../tools/commander/page/paneItem';
import { paneTipAt } from '../../../../../tools/commander/page/paneTips';

const list: ScrolledList = {
  clientLeft: 2,
  clientTop: 3,
  clientWidth: 400,
  clientHeight: 200,
  scrollTop: 40,
  getBoundingClientRect: () => ({ left: 10, top: 20 }),
};

const detailPlaces: PointerPlaces = {
  gitLeft: 140,
  gitSize: 16,
  name: { left: 24, top: 0, width: 110, height: 20 },
  extension: { left: 140, top: 0, width: 40, height: 20 },
  size: { left: 186, top: 0, width: 60, height: 20 },
  date: { left: 252, top: 0, width: 80, height: 20 },
};

const tilePlaces: PointerPlaces = {
  gitLeft: 0,
  gitSize: 0,
  name: { left: 8, top: 112, width: 144, height: 20 },
  size: { left: 8, top: 132, width: 144, height: 20 },
  date: { left: 8, top: 152, width: 144, height: 20 },
};

const modified = Date.UTC(2026, 11, 29, 16, 26);

function itemOf(overrides?: {
  readonly name?: string;
  readonly folder?: boolean;
  readonly under?: string;
  readonly archive?: string;
  readonly size?: number;
  readonly unreadFolders?: number;
  readonly up?: boolean;
}): PaneItemProps {
  const name = overrides?.name ?? 'Home.Alone.torrent';
  const folder = overrides?.folder ?? false;
  const dot = name.lastIndexOf('.');
  const base = folder || dot <= 0 ? name : name.slice(0, dot);
  const extension = folder || dot <= 0 ? '' : name.slice(dot + 1);
  return {
    side: 'left',
    index: 3,
    row: overrides?.up
      ? {
          key: '..',
          entry: undefined,
          base: '..',
          extension: '',
          repository: false,
        }
      : {
          key: `${overrides?.under ?? ''}${name}`,
          entry: {
            name,
            folder,
            link: false,
            size: overrides?.size ?? 21905,
            modified,
            hidden: false,
            ...(overrides?.unreadFolders !== undefined && {
              unreadFolders: overrides.unreadFolders,
            }),
          },
          base,
          extension,
          repository: false,
          ...(overrides?.under !== undefined && { under: overrides.under }),
        },
    look: {
      tab: '1',
      folder: 'C:\\Downloads',
      ...(overrides?.archive !== undefined && { archive: overrides.archive }),
      fileColors: noFileColors,
      gitMissing: false,
      dateFormat: 'YYYY-MM-DD HH:mm',
      filter: noFilter,
    },
    pairsClick: () => false,
    onMenu: () => {},
  };
}

const locatedDetail: Located = {
  index: 3,
  overCheck: false,
  left: 0,
  top: 60,
  width: 400,
  height: 20,
};

suite('Commander pane tooltips', () => {
  test('shows the full filename when a details name or extension cell is cut, and nothing when it fits', () => {
    const item = itemOf();
    const rowLeft = 12;
    const rowTop = 23 + 60 - 40;

    assert.strictEqual(
      paneTipAt({
        list,
        at: { x: rowLeft + 40, y: rowTop + 10 },
        located: locatedDetail,
        item,
        places: detailPlaces,
        cut: [],
      }),
      undefined,
    );

    assert.deepStrictEqual(
      paneTipAt({
        list,
        at: { x: rowLeft + 40, y: rowTop + 10 },
        located: locatedDetail,
        item,
        places: detailPlaces,
        cut: ['name'],
      }),
      {
        place: 'Home.Alone.torrent:name',
        said: [namedFile('Home.Alone.torrent', 'C:\\Downloads')],
        box: { left: rowLeft + 24, top: rowTop, width: 110, height: 20 },
      },
    );

    assert.deepStrictEqual(
      paneTipAt({
        list,
        at: { x: rowLeft + 150, y: rowTop + 10 },
        located: locatedDetail,
        item,
        places: detailPlaces,
        cut: ['extension'],
      }),
      {
        place: 'Home.Alone.torrent:extension',
        said: [namedFile('Home.Alone.torrent', 'C:\\Downloads')],
        box: { left: rowLeft + 140, top: rowTop, width: 40, height: 20 },
      },
    );

    assert.strictEqual(
      paneTipAt({
        list,
        at: { x: rowLeft + 150, y: rowTop + 10 },
        located: locatedDetail,
        item,
        places: detailPlaces,
        cut: ['name'],
      }),
      undefined,
    );
  });

  test('names folders without brackets, joins subfolder roots in flat view, and omits filesystem root inside archives', () => {
    const rowLeft = 12;
    const rowTop = 43;

    assert.deepStrictEqual(
      paneTipAt({
        list,
        at: { x: rowLeft + 30, y: rowTop + 10 },
        located: locatedDetail,
        item: itemOf({ name: 'project-playground-worktree', folder: true }),
        places: detailPlaces,
        cut: ['name'],
      })?.said,
      [namedFolder('project-playground-worktree', 'C:\\Downloads')],
    );

    assert.deepStrictEqual(
      paneTipAt({
        list,
        at: { x: rowLeft + 30, y: rowTop + 10 },
        located: locatedDetail,
        item: itemOf({ name: 'clip.mp4', under: 'nested\\sub\\' }),
        places: detailPlaces,
        cut: ['name'],
      })?.said,
      [namedFile('clip.mp4', 'C:\\Downloads\\nested\\sub')],
    );

    assert.deepStrictEqual(
      paneTipAt({
        list,
        at: { x: rowLeft + 30, y: rowTop + 10 },
        located: locatedDetail,
        item: itemOf({
          name: 'inside.txt',
          archive: 'C:\\Downloads\\pack.zip',
        }),
        places: detailPlaces,
        cut: ['name'],
      })?.said,
      [namedFile('inside.txt')],
    );
  });

  test('keeps unread-folder tooltips on the size cell over cut sizes, and tips cut size and date cells otherwise', () => {
    const rowLeft = 12;
    const rowTop = 43;

    assert.deepStrictEqual(
      paneTipAt({
        list,
        at: { x: rowLeft + 200, y: rowTop + 10 },
        located: locatedDetail,
        item: itemOf({ folder: true, unreadFolders: 2 }),
        places: detailPlaces,
        cut: ['size'],
      })?.said,
      strings.commander.unreadUnder(2),
    );

    assert.deepStrictEqual(
      paneTipAt({
        list,
        at: { x: rowLeft + 200, y: rowTop + 10 },
        located: locatedDetail,
        item: itemOf({ size: 21905 }),
        places: detailPlaces,
        cut: ['size'],
      })?.said,
      formatSize(21905),
    );

    assert.deepStrictEqual(
      paneTipAt({
        list,
        at: { x: rowLeft + 270, y: rowTop + 10 },
        located: locatedDetail,
        item: itemOf(),
        places: detailPlaces,
        cut: ['date'],
      })?.said,
      formatDate(modified, 'YYYY-MM-DD HH:mm'),
    );
  });

  test('tips cut name, size, and date lines on tiles and stays silent over checkboxes', () => {
    const locatedTile: Located = {
      index: 3,
      overCheck: false,
      left: 160,
      top: 40,
      width: 160,
      height: 180,
    };
    const tileLeft = 12 + 160;
    const tileTop = 23;
    const item = itemOf({ name: 'very-long-photo-name.png', size: 987654 });

    assert.deepStrictEqual(
      paneTipAt({
        list,
        at: { x: tileLeft + 40, y: tileTop + 120 },
        located: locatedTile,
        item,
        places: tilePlaces,
        cut: ['name'],
      }),
      {
        place: 'very-long-photo-name.png:name',
        said: [namedFile('very-long-photo-name.png', 'C:\\Downloads')],
        box: {
          left: tileLeft + 8,
          top: tileTop + 112,
          width: 144,
          height: 20,
        },
      },
    );

    assert.strictEqual(
      paneTipAt({
        list,
        at: { x: tileLeft + 40, y: tileTop + 120 },
        located: { ...locatedTile, overCheck: true },
        item,
        places: tilePlaces,
        cut: ['name'],
      }),
      undefined,
    );
  });
});
