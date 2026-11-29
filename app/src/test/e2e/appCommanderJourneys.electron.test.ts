import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { strings } from '../../lib/shared/strings';
import { waitFor } from '../helpers/fixtures';
import {
  app,
  opened,
  page,
  rowNames,
  select,
  sharedCommanderApp,
} from './commanderAppFixtures';
import { untilSettled } from './waits';

const bigSize = 4 * 1024 * 1024 * 1024;

const left = () => page.locator('.commander-pane').nth(0);

async function openBoth(from: string, into: string): Promise<void> {
  await select(path.basename(into));
  await page.keyboard.press('ControlOrMeta+ArrowLeft');
  await waitFor(
    async () => (await left().locator('.column-name').textContent()) === into,
    'the left side to open the target',
  );
  await select(path.basename(from));
  await page.keyboard.press('Enter');
  await waitFor(
    async () => (await rowNames()).includes('..'),
    'the source to be listed',
  );
}

async function leaveTo(name: string): Promise<void> {
  await page.keyboard.press('Backspace');
  await waitFor(
    async () => (await rowNames()).includes(name),
    'the folder above to be listed again',
  );
}

const button = (label: string) =>
  page.locator('.confirm-popup .confirm-button', { hasText: label });

const bigCopy = async (
  name: string,
): Promise<{ big: string; into: string }> => {
  const from = path.join(opened, `${name}-from`);
  const into = path.join(opened, `${name}-into`);
  fs.mkdirSync(from);
  fs.mkdirSync(into);
  const big = path.join(from, 'big.bin');
  const handle = fs.openSync(big, 'w');
  fs.ftruncateSync(handle, bigSize);
  fs.closeSync(handle);
  await openBoth(from, into);
  await select('big');
  await page.keyboard.press('F5');
  await page.locator('.confirm-popup').waitFor();
  await page.keyboard.press('Enter');
  return { big, into };
};

suite('App commander journeys', () => {
  sharedCommanderApp();

  test('copies over the files there already as each question about them is answered, overwriting one, skipping one and keeping both of the third, leaving the sources as they were', async () => {
    const from = path.join(opened, 'clash-from');
    const into = path.join(opened, 'clash-into');
    fs.mkdirSync(from);
    fs.mkdirSync(into);
    for (const name of ['a', 'b', 'c']) {
      fs.writeFileSync(path.join(from, `${name}.txt`), `new ${name}`);
      fs.writeFileSync(path.join(into, `${name}.txt`), `old ${name}`);
    }
    await openBoth(from, into);
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.press('F5');
    await page.locator('.confirm-popup').waitFor();
    await page.keyboard.press('Enter');
    for (const [name, answer] of [
      ['a', strings.commander.overwrite],
      ['b', strings.commander.skip],
      ['c', strings.commander.keepBoth],
    ] as const) {
      await page
        .locator('.transfer-clash-path', { hasText: `${name}.txt` })
        .first()
        .waitFor();
      await button(answer).click();
    }
    await page.locator('.transfer-popup').waitFor({ state: 'detached' });
    const copied = Object.fromEntries(
      fs
        .readdirSync(into)
        .toSorted()
        .map((name) => [name, fs.readFileSync(path.join(into, name), 'utf8')]),
    );
    const kept = Object.entries(copied).filter(
      ([name]) => !['a.txt', 'b.txt', 'c.txt'].includes(name),
    );
    assert.deepStrictEqual(
      [copied['a.txt'], copied['b.txt'], copied['c.txt'], kept.length],
      ['new a', 'old b', 'old c', 1],
      JSON.stringify(copied),
    );
    assert.strictEqual(kept[0]?.[1], 'new c');
    assert.deepStrictEqual(
      ['a', 'b', 'c'].map((name) =>
        fs.readFileSync(path.join(from, `${name}.txt`), 'utf8'),
      ),
      ['new a', 'new b', 'new c'],
    );
    await leaveTo('clash-from');
  });

  test('stops a copy under way on Stop, leaving no part of the file it was copying and the source whole', async () => {
    const { big, into } = await bigCopy('stop');
    try {
      await button(strings.commander.stopTransfer).click();
      await page.locator('.transfer-popup').waitFor({ state: 'detached' });
      assert.deepStrictEqual(fs.readdirSync(into), []);
      assert.strictEqual(fs.statSync(big).size, bigSize);
    } finally {
      fs.rmSync(big, { force: true });
    }
    await leaveTo('stop-from');
  });

  test('asks before quitting while a copy runs, saying quitting stops it, Cancel keeping the app and the copy running', async () => {
    const from = path.join(opened, 'quit-from');
    const into = path.join(opened, 'quit-into');
    fs.mkdirSync(from);
    fs.mkdirSync(into);
    fs.writeFileSync(path.join(from, 'held.txt'), 'new');
    fs.writeFileSync(path.join(into, 'held.txt'), 'old');
    try {
      await openBoth(from, into);
      await select('held');
      await page.keyboard.press('F5');
      await page.locator('.confirm-popup').waitFor();
      await page.keyboard.press('Enter');
      const held = page.locator('.transfer-clash-path', {
        hasText: 'held.txt',
      });
      await held.first().waitFor();
      void app.evaluate(({ app: running }) => running.quit());
      const quitting = page.locator('.confirm-popup', {
        hasText: strings.commander.quitStopsTransfers,
      });
      await quitting.waitFor();
      await quitting
        .locator('.confirm-button', { hasText: strings.confirm.cancel })
        .click();
      await quitting.waitFor({ state: 'detached' });
      assert.strictEqual(
        await app.evaluate(
          ({ BrowserWindow }) => BrowserWindow.getAllWindows().length,
        ),
        1,
      );
      assert.strictEqual(
        await untilSettled(() => held.count(), 'the question of the copy'),
        1,
      );
      await button(strings.commander.stopTransfer).click();
      await page.locator('.transfer-popup').waitFor({ state: 'detached' });
      assert.strictEqual(
        fs.readFileSync(path.join(into, 'held.txt'), 'utf8'),
        'old',
      );
    } finally {
      fs.rmSync(from, { recursive: true, force: true });
      fs.rmSync(into, { recursive: true, force: true });
    }
  });
});
