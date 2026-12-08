import { pathMenuItem } from './pathMenuItems';
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ElectronApplication, Page } from 'playwright-core';
import { afterAll, beforeAll, suite, test } from 'vitest';
import { removeFolder, tempFolder } from '../helpers/tempFolders';
import { closeOrKill, launchApp } from './appLaunch';
import { showTab } from './tabReturns';
import { untilSettled, waitForFocus } from './waits';
import { strings } from '../../lib/shared/strings';

suite('App canvas content', () => {
  let folder: string;
  const savedBoard = () =>
    fs.promises
      .readFile(path.join(folder, 'notes.canvas'), 'utf8')
      .catch(() => '');
  let app: ElectronApplication;
  let page: Page;

  const seenBoard = () =>
    page
      .locator('.board-host')
      .evaluate((element: HTMLElement) => element.seenBoard?.());

  const kindsOf = async (words: string) =>
    (await seenBoard())?.pieces
      .find(({ kinds }) => kinds.map(([text]) => text).join('') === words)
      ?.kinds.map(([, kind]) => kind)
      .filter((kind) => kind !== '');

  const pointAt = async (cell: { column: number; row: number }) => {
    const seen = await seenBoard();
    const box = await page.locator('.board-host').boundingBox();
    const ratio = await page.evaluate(() => devicePixelRatio);
    assert.ok(seen !== undefined && box !== null);
    const point = {
      x:
        box.x +
        (cell.column - seen.origin.column + 0.5) * (seen.advance / ratio),
      y: box.y + (cell.row - seen.origin.row + 0.5) * (seen.rowHeight / ratio),
    };
    assert.ok(
      point.x >= box.x &&
        point.x < box.x + box.width &&
        point.y >= box.y &&
        point.y < box.y + box.height,
      `the cell ${JSON.stringify(cell)} is on the canvas shown, ${String(box.width)} by ${String(box.height)}, from ${JSON.stringify(seen.origin)}`,
    );
    return point;
  };

  const advanceSeen = async () => (await seenBoard())?.advance ?? 0;

  const zoomNotch = async (by: number) => {
    const at = await pointAt({ column: 62, row: 1 });
    await page.mouse.move(at.x, at.y);
    await page.keyboard.down('ControlOrMeta');
    await page.mouse.wheel(0, by);
    await page.keyboard.up('ControlOrMeta');
  };

  beforeAll(async () => {
    folder = tempFolder('app-canvas-content');
    const profile = path.join(folder, 'profile');
    fs.mkdirSync(profile);
    const board = path.join(folder, 'notes.canvas');
    fs.writeFileSync(path.join(folder, 'note.md'), '# Note\nbody\n');
    fs.writeFileSync(
      board,
      JSON.stringify({
        nodes: [
          {
            id: 'marked',
            type: 'text',
            text: 'plain words\n# Heading',
            x: 0,
            y: 0,
            width: 210,
            height: 72,
          },
          {
            id: 'linked',
            type: 'link',
            url: 'https://example.invalid/linked',
            x: 0,
            y: 108,
            width: 210,
            height: 72,
          },
          {
            id: 'filed',
            type: 'file',
            file: 'note.md',
            x: 0,
            y: 216,
            width: 210,
            height: 72,
          },
          ...['from', 'to'].map((id, at) => ({
            id,
            type: 'text',
            text: id,
            x: 420 + at * 280,
            y: 0,
            width: 70,
            height: 54,
          })),
          {
            id: 'other',
            type: 'text',
            text: 'other',
            x: 700,
            y: 180,
            width: 70,
            height: 54,
          },
        ],
        edges: [
          {
            id: 'wired',
            fromNode: 'from',
            fromSide: 'right',
            toNode: 'to',
            toSide: 'left',
          },
        ],
      }),
    );
    fs.writeFileSync(
      path.join(profile, 'state.json'),
      JSON.stringify({
        tabs: [
          { id: '1', tool: 'commander', root: folder },
          { id: '2', tool: 'canvas', root: board },
        ],
        activeTab: '2',
      }),
    );
    app = await launchApp(profile);
    page = await app.firstWindow();
  });

  afterAll(async () => {
    if (app !== undefined) {
      await closeOrKill(app);
    }
    removeFolder(folder);
  });

  test('colors the text of a text node as Markdown, as the viewer colors a Markdown file, a heading in the colors of the theme and plain words in none', async () => {
    await page.locator('.board-host canvas').first().waitFor();
    await untilSettled(
      async () => JSON.stringify(await kindsOf('# Heading')),
      'the heading colored',
      { accepted: (kinds) => kinds !== undefined && kinds !== '[]' },
    );
    assert.deepStrictEqual(await kindsOf('plain words'), []);
  });

  test('keeps the colors of a colored line on the frame each character is typed into it rather than blinking it plain while the new colors arrive', async () => {
    await page.locator('.board-host canvas').first().waitFor();
    await untilSettled(
      async () => JSON.stringify(await kindsOf('# Heading')),
      'the heading colored',
      { accepted: (kinds) => kinds !== undefined && kinds !== '[]' },
    );
    const inside = await pointAt({ column: 4, row: 2 });
    await page.mouse.dblclick(inside.x, inside.y);
    await page.locator('.board-cursor').waitFor();
    await page.keyboard.press('ControlOrMeta+End');
    await page.evaluate(() => {
      const host = document.querySelector<HTMLElement>('.board-host');
      const cursor = document.querySelector<HTMLElement>('.board-cursor');
      const frames: {
        readonly text: string;
        readonly kinds: readonly string[];
      }[] = [];
      const record = () => {
        const seen = host?.seenBoard?.();
        const piece = seen?.pieces.find(({ kinds }) =>
          kinds
            .map(([text]) => text)
            .join('')
            .startsWith('# Heading'),
        );
        if (piece !== undefined) {
          frames.push({
            text: piece.kinds.map(([text]) => text).join(''),
            kinds: piece.kinds
              .map(([, kind]) => kind)
              .filter((kind) => kind !== ''),
          });
          return;
        }
        const row = seen?.rows.find((line) => line.includes('# Heading'));
        if (row !== undefined) {
          frames.push({ text: row.trim(), kinds: [] });
        }
      };
      const observer = new MutationObserver(record);
      if (cursor !== null) {
        observer.observe(cursor, {
          attributes: true,
          attributeFilter: ['style'],
        });
      }
      Reflect.set(globalThis, 'stopTypedHeadingWatch', () => {
        observer.disconnect();
        return frames;
      });
    });
    try {
      await page.keyboard.type(' more');
      await untilSettled(
        async () => JSON.stringify(await kindsOf('# Heading more')),
        'the edited heading colored',
        { accepted: (kinds) => kinds !== undefined && kinds !== '[]' },
      );
      const frames: readonly {
        readonly text: string;
        readonly kinds: readonly string[];
      }[] = JSON.parse(
        await page.evaluate(() => {
          const stop: unknown = Reflect.get(
            globalThis,
            'stopTypedHeadingWatch',
          );
          return JSON.stringify(typeof stop === 'function' ? stop() : []);
        }),
      );
      assert.deepStrictEqual(
        frames.filter(({ kinds }) => kinds.length === 0),
        [],
        JSON.stringify(frames),
      );
      assert.deepStrictEqual(
        [
          ...new Set(
            frames
              .map(({ text }) => text)
              .filter((text) => text !== '# Heading'),
          ),
        ],
        [
          '# Heading ',
          '# Heading m',
          '# Heading mo',
          '# Heading mor',
          '# Heading more',
        ],
        JSON.stringify(frames),
      );
    } finally {
      await page.evaluate(() => {
        const stop: unknown = Reflect.get(globalThis, 'stopTypedHeadingWatch');
        if (typeof stop === 'function') {
          stop();
        }
        Reflect.deleteProperty(globalThis, 'stopTypedHeadingWatch');
      });
      await page.keyboard.press('Escape');
      await page.keyboard.press('ControlOrMeta+Z');
      await page.keyboard.press('Escape');
      await untilSettled(
        async () => JSON.stringify(await kindsOf('# Heading')),
        'the heading restored',
        { accepted: (kinds) => kinds !== undefined && kinds !== '[]' },
      );
    }
  });

  test('signs a file or link node in its top border, where a group has its label, and names its kind in a tooltip once the pointer is on the sign, a text node unsigned', async () => {
    const rows = (await seenBoard())?.rows ?? [];
    const origin = (await seenBoard())?.origin ?? { column: 0, row: 0 };
    const signOn = (row: number) =>
      (rows[row - origin.row] ?? '').charAt(3 - origin.column);
    assert.deepStrictEqual([signOn(0), signOn(6), signOn(12)], ['─', '∞', '≡']);
    const tip = page.locator('.card.tip');
    for (const [row, named] of [
      [6, strings.canvas.nodeKinds.link],
      [12, strings.canvas.nodeKinds.file],
    ] as const) {
      const sign = await pointAt({ column: 3, row });
      await page.mouse.move(sign.x, sign.y);
      await tip.waitFor();
      assert.strictEqual(
        await tip.locator('.card-message').textContent(),
        named,
      );
      const beside = await pointAt({ column: 5, row });
      await page.mouse.move(beside.x, beside.y);
      await tip.waitFor({ state: 'detached' });
    }
  });

  test('draws a link node as its URL in the color of a link, and opens it outside the app from Link and Open with OS in the menu a right click opens', async () => {
    await page.locator('.board-host canvas').first().waitFor();
    await untilSettled(
      async () =>
        JSON.stringify(await kindsOf('https://example.invalid/linked')),
      'the link drawn',
      { accepted: (kinds) => kinds === JSON.stringify(['link']) },
    );
    await app.evaluate(({ shell }) => {
      const opened: string[] = [];
      Reflect.set(globalThis, 'openedLinks', opened);
      shell.openExternal = (url: string) => {
        opened.push(url);
        return Promise.resolve();
      };
    });
    const opened = () =>
      app.evaluate(() =>
        JSON.stringify(Reflect.get(globalThis, 'openedLinks')),
      );
    const inside = await pointAt({ column: 4, row: 7 });
    await page.mouse.click(inside.x, inside.y, { button: 'right' });
    await page
      .locator('.context-menu .menu-item', { hasText: strings.canvas.linkMenu })
      .click();
    await page
      .locator('.submenu .menu-item', {
        hasText: strings.commander.openWithSystem,
      })
      .click();
    await untilSettled(opened, 'the link opened from its menu', {
      accepted: (urls) =>
        urls === JSON.stringify(['https://example.invalid/linked']),
    });
  });

  test('draws a file node as its path over the head of its text, colored as the language of its name, and opens the file in a viewer tab from File in the menu a right click opens, as every path offers it', async () => {
    await untilSettled(
      async () =>
        JSON.stringify([await kindsOf('note.md'), await kindsOf('# Note')]),
      'the file drawn',
      {
        accepted: (kinds) => {
          const [shownPath, heading]: unknown[] = JSON.parse(kinds);
          return (
            JSON.stringify(shownPath) === JSON.stringify(['link']) &&
            Array.isArray(heading) &&
            heading.length > 0
          );
        },
      },
    );
    const inside = await pointAt({ column: 4, row: 13 });
    await page.mouse.click(inside.x, inside.y, { button: 'right' });
    await page
      .locator('.context-menu .menu-item', { hasText: strings.canvas.fileMenu })
      .click();
    await page
      .locator('.submenu .menu-item', {
        hasText: strings.commander.openWithViewer,
      })
      .click();
    await page
      .locator('.tabs .tab.active .tab-name', { hasText: 'note.md' })
      .waitFor();
    await showTab(page, 1);
    await page.locator('.board-host canvas').first().waitFor();
  });

  test('types the path of a file node on a double click, its subpath after a #, rather than opening it, and writes it into the node once saved', async () => {
    const inside = await pointAt({ column: 4, row: 13 });
    await page.mouse.dblclick(inside.x, inside.y);
    await page.keyboard.press('End');
    await page.keyboard.type('#Note');
    await page.keyboard.press('Enter');
    await page.keyboard.press('ControlOrMeta+S');
    await untilSettled(savedBoard, 'the path typed saved', {
      accepted: (text) =>
        /"id":"filed"[^}]*"file":"note\.md"[^}]*"subpath":"#Note"/.test(text),
    });
    await page.mouse.click(inside.x, inside.y);
    await page.keyboard.press('Enter');
    await page.keyboard.press('End');
    for (let at = 0; at < 5; at++) {
      await page.keyboard.press('Backspace');
    }
    await page.keyboard.press('Escape');
    await page.keyboard.press('ControlOrMeta+S');
    await untilSettled(savedBoard, 'the subpath deleted saved', {
      accepted: (text) =>
        /"id":"filed"[^}]*"file":"note\.md"/.test(text) &&
        !/"subpath"/.test(text),
    });
  });

  test('labels an edge selected on Enter, typing its label halfway along it, ends it on Enter and writes the label into the edge in its file', async () => {
    await showTab(page, 1);
    await page.locator('.board-host canvas').first().waitFor();
    const middle = await pointAt({ column: 85, row: 1 });
    await page.mouse.click(middle.x, middle.y);
    await page.keyboard.press('Enter');
    await page.keyboard.type('uses');
    await page.keyboard.press('Enter');
    await untilSettled(
      async () =>
        (await seenBoard())?.rows.some((row) => /[─═] uses [─═]/.test(row)) ??
        false,
      'the label of the edge drawn',
      { accepted: (drawn) => drawn },
    );
    await page.keyboard.press('ControlOrMeta+S');
    await untilSettled(savedBoard, 'the label of the edge saved', {
      accepted: (text) => /"id":"wired"[^}]*"label":"uses"/.test(text),
    });
  });

  test('moves the end of the edge selected dragged onto another node to the side of it nearest the pointer, writing it into the edge in its file', async () => {
    const end = await pointAt({ column: 99, row: 1 });
    const onto = await pointAt({ column: 104, row: 10 });
    await page.mouse.move(end.x, end.y);
    await page.mouse.down();
    await page.mouse.move(onto.x, onto.y, { steps: 5 });
    await page.mouse.up();
    await page.keyboard.press('ControlOrMeta+S');
    await untilSettled(savedBoard, 'the end of the edge moved and saved', {
      accepted: (text) =>
        /"id":"wired"[^}]*"toNode":"other","toSide":"top"/.test(text),
    });
  });

  test('places a file dropped on the canvas as a file node where it fell, by its path from the folder of the canvas, writing it into its file once saved', async () => {
    await page.evaluate(() => {
      const input = document.createElement('input');
      input.type = 'file';
      input.id = 'dropped-files';
      input.hidden = true;
      document.body.append(input);
    });
    await page.setInputFiles('#dropped-files', [path.join(folder, 'note.md')]);
    const at = await pointAt({ column: 40, row: 20 });
    await page.evaluate(({ x, y }) => {
      const data = new DataTransfer();
      for (const file of document.querySelector<HTMLInputElement>(
        '#dropped-files',
      )?.files ?? []) {
        data.items.add(file);
      }
      const body = document.querySelector('.board-body');
      for (const type of ['dragenter', 'dragover', 'drop']) {
        body?.dispatchEvent(
          new DragEvent(type, {
            dataTransfer: data,
            bubbles: true,
            cancelable: true,
            clientX: x,
            clientY: y,
          }),
        );
      }
    }, at);
    await page.keyboard.press('ControlOrMeta+S');
    await untilSettled(savedBoard, 'the file dropped placed and saved', {
      accepted: (text) =>
        (text.match(/"type":"file","file":"note\.md"/g) ?? []).length === 2,
    });
  });

  test('places a file node of a path pasted on the canvas, quoted as Windows copies a path, as a file dropped on it is', async () => {
    const note = path.join(folder, 'note.md');
    await app.evaluate(
      ({ clipboard }, copied) => clipboard.writeText(`"${copied}"`),
      note,
    );
    const empty = await pointAt({ column: 80, row: 16 });
    await page.mouse.click(empty.x, empty.y);
    await page.keyboard.press('ControlOrMeta+V');
    await page.keyboard.press('ControlOrMeta+S');
    await untilSettled(savedBoard, 'the path pasted placed and saved', {
      accepted: (text) =>
        (text.match(/"type":"file","file":"note\.md"/g) ?? []).length === 3,
    });
  });

  test('places a link node of a URL pasted on the canvas, writing it into its file once saved', async () => {
    await app.evaluate(({ clipboard }) =>
      clipboard.writeText('https://example.invalid/pasted'),
    );
    const empty = await pointAt({ column: 40, row: 4 });
    await page.mouse.click(empty.x, empty.y);
    await page.keyboard.press('ControlOrMeta+V');
    await page.keyboard.press('ControlOrMeta+S');
    await untilSettled(savedBoard, 'the link pasted placed and saved', {
      accepted: (text) =>
        text.includes('"type":"link","url":"https://example.invalid/pasted"'),
    });
  });

  test('zooms the canvas on Mod and the wheel around the pointer, a device pixel of the width of a cell a notch, its nodes on the cells of the board they were on, and back to the size of the font on Mod+0', async () => {
    const corner = { column: 60, row: 0 };
    const drawnAt = async () => {
      const seen = await seenBoard();
      return (
        seen?.rows[corner.row - seen.row]?.charAt(
          corner.column - seen.column,
        ) ?? ''
      );
    };
    await page.locator('.board-host canvas').first().waitFor();
    const before = await untilSettled(advanceSeen, 'the canvas drawn at rest', {
      accepted: (now) => now > 0,
    });
    assert.strictEqual(await drawnAt(), '┌');
    await zoomNotch(-100);
    await untilSettled(advanceSeen, 'the canvas zoomed in', {
      accepted: (now) => now === before + 1,
    });
    assert.strictEqual(await drawnAt(), '┌');
    await zoomNotch(100);
    await untilSettled(advanceSeen, 'the canvas zoomed back', {
      accepted: (now) => now === before,
    });
    assert.strictEqual(await drawnAt(), '┌');
    await zoomNotch(-100);
    await zoomNotch(-100);
    await untilSettled(advanceSeen, 'the canvas zoomed in twice', {
      accepted: (now) => now === before + 2,
    });
    await page.locator('.board-body').focus();
    await page.keyboard.press('ControlOrMeta+0');
    await untilSettled(advanceSeen, 'the zoom reset on Mod+0', {
      accepted: (now) => now === before,
    });
  });

  test('goes back to where the canvas opens, the top left of its nodes, on Home', async () => {
    await page.locator('.board-body').focus();
    await page.keyboard.press('Home');
    const opened = await untilSettled(
      async () => JSON.stringify((await seenBoard())?.origin),
      'the canvas where it opens',
    );
    const middle = await pointAt({ column: 40, row: 10 });
    await page.mouse.move(middle.x, middle.y);
    await page.mouse.wheel(0, 300);
    await untilSettled(
      async () => JSON.stringify((await seenBoard())?.origin),
      'the canvas scrolled away',
      { accepted: (now) => now !== opened },
    );
    await page.keyboard.press('Home');
    await untilSettled(
      async () => JSON.stringify((await seenBoard())?.origin),
      'the canvas back where it opens',
      { accepted: (now) => now === opened },
    );
  });

  const newCanvas = async (name: string) => {
    const made = path.join(folder, name);
    await showTab(page, 0);
    await page.locator('.commander-pane').last().click();
    await page.keyboard.press('Shift+F4');
    const prompt = page.locator('.prompt-input');
    await prompt.waitFor();
    await prompt.fill(name);
    await prompt.press('Enter');
    await page
      .locator('.tabs .tab.active .tab-name', { hasText: name })
      .waitFor();
    await waitForFocus(page.locator('.editor .editor-content'), 'the editor');
    await page.keyboard.press('ControlOrMeta+S');
    await untilSettled(
      () => Promise.resolve(fs.existsSync(made)),
      'the new file written',
      { accepted: (written) => written },
    );
    await page.keyboard.press('ControlOrMeta+Shift+O');
    await pathMenuItem(
      page.locator('.open-with-popup'),
      strings.commander.openWithCanvas,
    ).click();
    await page.locator('.board-host canvas').first().waitFor();
    return made;
  };

  test('makes a new canvas of a file named on Shift+F4 in the commander, which opens it in the editor as any new file, and draws its empty file as an empty canvas once opened with Canvas from the menu of its path', async () => {
    const fresh = await newCanvas('fresh.canvas');
    assert.strictEqual(fs.readFileSync(fresh, 'utf8'), '');
    await page
      .locator('.tabs .tab.active .tab-name', { hasText: 'fresh.canvas' })
      .waitFor();
  });

  test('places the first node of a new canvas where the pointer is once it moves, though the pointer had not moved over the canvas before Mod+1, and keeps the view where it was as the nodes change, rather than fitting it to them again', async () => {
    const placed = await newCanvas('placed.canvas');
    await page.locator('.board-body').focus();
    await page.keyboard.press('ControlOrMeta+1');
    const seen = await seenBoard();
    assert.ok(seen !== undefined);
    const cell = { column: seen.origin.column + 40, row: seen.origin.row + 12 };
    const spot = await pointAt(cell);
    await page.mouse.move(spot.x - 30, spot.y - 30);
    await page.mouse.move(spot.x, spot.y, { steps: 3 });
    await page.mouse.click(spot.x, spot.y);
    await page.keyboard.press('ControlOrMeta+S');
    const written = await untilSettled(
      () => fs.promises.readFile(placed, 'utf8').catch(() => ''),
      'the node placed and saved',
      { accepted: (text) => text.includes('"type":"text"') },
    );
    const [node] = JSON.parse(written).nodes;
    assert.deepStrictEqual(
      [node?.x, node?.y],
      [cell.column * 7, cell.row * 18],
    );
    assert.deepStrictEqual((await seenBoard())?.origin, seen.origin);
  });
});
