import { brand } from '../../../lib/shared/brand';
import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  keepOnAppPage,
  lockDown,
  externalUrl,
  opensExternally,
} from '../../../boot/lockDown';

suite('Locking the window down', () => {
  test('grants the page no permission and downloads nothing, as Alt and a click on a link of a document viewed made the app fetch it', () => {
    const answers: boolean[] = [];
    const listeners = new Map<
      string,
      (event: { preventDefault(): void }) => void
    >();
    let checked: (() => boolean) | undefined;
    let prevented = 0;
    lockDown({
      setPermissionRequestHandler: (handler) =>
        handler(undefined, 'media', (granted) => answers.push(granted)),
      setPermissionCheckHandler: (handler) => {
        checked = handler;
      },
      on: (event, listener) => {
        listeners.set(event, listener);
      },
    });
    listeners.get('will-download')?.({ preventDefault: () => prevented++ });

    assert.deepStrictEqual(
      [answers, checked?.(), prevented],
      [[false], false, 1],
    );

    let requestCalls = 0;
    let checkCalls = 0;
    let downloadListeners = 0;
    const sharedSession = {
      setPermissionRequestHandler: () => {
        requestCalls++;
      },
      setPermissionCheckHandler: () => {
        checkCalls++;
      },
      on: () => {
        downloadListeners++;
      },
    };
    lockDown(sharedSession);
    lockDown(sharedSession);
    lockDown(sharedSession);
    assert.deepStrictEqual(
      [requestCalls, checkCalls, downloadListeners],
      [1, 1, 1],
    );

    let secondDownloads = 0;
    const otherSession = {
      setPermissionRequestHandler: () => undefined,
      setPermissionCheckHandler: () => undefined,
      on: () => {
        secondDownloads++;
      },
    };
    lockDown(otherSession);
    assert.strictEqual(secondDownloads, 1);

    let failOnce = true;
    let recoveredDownloads = 0;
    const flakySession = {
      setPermissionRequestHandler: () => undefined,
      setPermissionCheckHandler: () => undefined,
      on: () => {
        if (failOnce) {
          failOnce = false;
          throw new Error('boom');
        }
        recoveredDownloads++;
      },
    };
    assert.throws(() => lockDown(flakySession), /boom/);
    lockDown(flakySession);
    lockDown(flakySession);
    assert.strictEqual(recoveredDownloads, 1);
  });

  test('opens only https and mail links outside the app', () => {
    assert.ok(opensExternally(brand.repository));
    assert.ok(opensExternally('mailto:someone@example.com'));
    for (const url of [
      'http://example.com/',
      'file:///C:/Windows/notepad.exe',
      'app://app/index.html',
      'javascript:alert(1)',
      '',
    ]) {
      assert.ok(!opensExternally(url), url);
    }
  });

  test('hands a mail link out with its address, subject and body alone, as some mail clients attached a file a link of a document viewed named by attach=', () => {
    assert.strictEqual(
      externalUrl(
        'mailto:a@example.com?subject=Hi&attach=C:/Users/u/.ssh/id_rsa&body=Text',
      ),
      'mailto:a@example.com?subject=Hi&body=Text',
    );
    assert.strictEqual(
      externalUrl('https://example.com/?attach=x'),
      'https://example.com/?attach=x',
    );
    assert.strictEqual(
      externalUrl('https://example.com'),
      'https://example.com/',
    );
    assert.strictEqual(externalUrl('file:///C:/x.exe'), undefined);
    assert.strictEqual(
      externalUrl('mailto:a@example.com,b+tag@example.com?subject=Hi'),
      'mailto:a@example.com,b+tag@example.com?subject=Hi',
    );
    assert.strictEqual(externalUrl('mailto:?subject=Hi'), 'mailto:?subject=Hi');
    for (const bad of [
      'mailto:a@example.com" --attach="C:/secret',
      'mailto:a@example.com --attach=secret',
      'mailto:a@example.com%3Fattach=secret',
      'mailto:a@example.com%26attach=secret',
      'mailto:a@example.com%0D%0Aattach=secret',
      'mailto:a@example.com%00',
      'mailto:-flag@example.com',
      'mailto:a@example.com,-flag@example.com',
      'mailto:a@example.com%2C-flag@example.com',
      'mailto://evil.com/a@example.com',
      'mailto:/flag',
      'mailto:a@example.com\\secret',
    ]) {
      assert.strictEqual(externalUrl(bad), undefined, bad);
    }
  });

  test('lets the window go nowhere but its own page, by a link or a redirect, as a file it serves, such as an SVG, would run as a page of the app', () => {
    const listeners = new Map<
      string,
      (event: { readonly url: string; preventDefault(): void }) => void
    >();
    keepOnAppPage({
      on: (event, listener) => {
        listeners.set(event, listener);
      },
    });
    const prevented = (event: string, url: string) => {
      let blocked = false;
      listeners.get(event)?.({
        url,
        preventDefault: () => {
          blocked = true;
        },
      });
      return blocked;
    };

    assert.deepStrictEqual(
      ['will-navigate', 'will-redirect'].map((event) =>
        [
          'app://app/index.html',
          'app://app/commander-file?tab=1&file=drawing.svg',
          'https://example.com/',
        ].map((url) => prevented(event, url)),
      ),
      [
        [false, true, true],
        [false, true, true],
      ],
    );
  });
});
