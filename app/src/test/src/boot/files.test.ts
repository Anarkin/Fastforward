import * as assert from 'node:assert';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import {
  appFile,
  captureOverlayPage,
  isAppPage,
  isCaptureOverlayPage,
  isSizerOverlayPage,
  privilegedAppScheme,
  sizerOverlayPage,
  startsAppPage,
  windowPage,
} from '../../../boot/files';

const start = (url: string, isMainFrame = true, isSameDocument = false) =>
  startsAppPage({ url, isMainFrame, isSameDocument });

suite('App files', () => {
  const root = path.resolve('dist');

  test('serves the page and its files from the build folder', () => {
    assert.strictEqual(
      appFile(root, 'app://app/index.html'),
      path.join(root, 'index.html'),
    );
    assert.strictEqual(
      appFile(root, 'app://app/'),
      path.join(root, 'index.html'),
    );
    assert.strictEqual(
      appFile(root, 'app://app/webview.js?v=1'),
      path.join(root, 'webview.js'),
    );
  });

  test('serves nothing outside the build folder or from another host', () => {
    for (const url of [
      'app://app/%2e%2e/package.json',
      'app://app/..%5Cpackage.json',
      'app://app/..%2Fpackage.json',
    ]) {
      const file = appFile(root, url);
      assert.ok(
        file === undefined || file.startsWith(root + path.sep),
        `${url} served ${file}`,
      );
    }
    assert.strictEqual(appFile(root, 'app://other/index.html'), undefined);
  });

  test('serves nothing for a path whose percent signs encode no character, rather than throwing', () => {
    for (const url of [
      'app://app/%E0%A4%A',
      'app://app/%zz.js',
      'app://app/%',
    ]) {
      assert.strictEqual(appFile(root, url), undefined, url);
    }
  });

  test('takes messages and navigation only from its own page and origin, not one that only starts the same', () => {
    assert.ok(isAppPage('app://app/index.html'));
    for (const url of [
      'app://app.evil/index.html',
      'app://application/index.html',
      'app://app:1/index.html',
      'https://app/index.html',
      'about:blank',
      '',
    ]) {
      assert.ok(!isAppPage(url), url);
    }
  });

  test('connects anew only once its own page starts loading, not for a navigation it blocks, such as a file dropped on the window', () => {
    assert.ok(start('app://app/index.html'));
    assert.ok(!start('file:///C:/Users/me/dropped.txt'));
    assert.ok(!start('https://example.com/'));
    assert.ok(!start('app://app/index.html#top', true, true));
    assert.ok(!start('app://app/index.html', false));
  });

  test('takes only its own page for the page, not a file it serves beside it, as an SVG shown would run as a page of the app', () => {
    assert.ok(isAppPage('app://app/index.html'));
    for (const url of [
      'app://app/commander-file?tab=1&file=drawing.svg',
      'app://app/image?path=drawing.svg',
      'app://app/webview.js',
      'app://app/',
      'app://app.evil/index.html',
      'https://app/index.html',
      '',
    ]) {
      assert.ok(!isAppPage(url), url);
    }
    assert.ok(!start('app://app/commander-file?tab=1&file=a.svg'));
  });

  test('loads the page of a window opened to be seen at its opening, which the page plays once, and the page of a spare window kept hidden for a tab dragged out without it, as a window that follows the pointer has nothing to open with', () => {
    assert.strictEqual(windowPage(true), 'app://app/index.html#opening');
    assert.strictEqual(windowPage(false), 'app://app/index.html');
    assert.ok(isAppPage(windowPage(true)));
    assert.ok(start(windowPage(true)));
  });

  test('recognizes only the capture overlay page URL and never confuses it with the main app page', () => {
    assert.strictEqual(captureOverlayPage, 'app://app/captureOverlay.html');
    assert.ok(isCaptureOverlayPage(captureOverlayPage));
    assert.ok(!isAppPage(captureOverlayPage));
    for (const url of [
      'app://app/index.html',
      'app://app/captureOverlay.html?x=1',
      'app://app.evil/captureOverlay.html',
      'https://app/captureOverlay.html',
      '',
    ]) {
      assert.ok(!isCaptureOverlayPage(url), url);
    }
  });

  test('recognizes only the sizer overlay page URL and never confuses it with the main app or capture overlay pages', () => {
    assert.strictEqual(sizerOverlayPage, 'app://app/sizerOverlay.html');
    assert.ok(isSizerOverlayPage(sizerOverlayPage));
    assert.ok(!isAppPage(sizerOverlayPage));
    assert.ok(!isCaptureOverlayPage(sizerOverlayPage));
    for (const url of [
      'app://app/index.html',
      'app://app/captureOverlay.html',
      'app://app/sizerOverlay.html?x=1',
      'app://app.evil/sizerOverlay.html',
      'https://app/sizerOverlay.html',
      '',
    ]) {
      assert.ok(!isSizerOverlayPage(url), url);
    }
  });

  test('registers the app scheme as standard, secure, streaming, fetch-capable and V8 code-cached so Chromium reuses compiled renderer bytecode across windows and launches', () => {
    assert.deepStrictEqual(privilegedAppScheme, {
      scheme: 'app',
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true,
        codeCache: true,
      },
    });
  });
});
