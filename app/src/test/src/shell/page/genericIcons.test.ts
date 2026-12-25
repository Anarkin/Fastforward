import * as assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { suite, test } from 'vitest';
import {
  iconOutlines,
  showGenericIcons,
} from '../../../../shell/page/genericIcons';

type Page = Parameters<typeof showGenericIcons>[0];

function posingAsPage(fake: object): Page {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return fake as unknown as Page;
}

function fakePage(look: { color: string; opacity: string; ratio: number }) {
  const variables = new Map<string, string>();
  const listeners = new Map<string, () => void>();
  const page = {
    get devicePixelRatio() {
      return look.ratio;
    },
    matchMedia: (query: string) => ({
      addEventListener: (_type: string, listener: () => void) =>
        listeners.set(query, listener),
      removeEventListener: () => listeners.delete(query),
    }),
    getComputedStyle: () => ({ color: look.color, opacity: look.opacity }),
    document: {
      body: { append: () => undefined },
      documentElement: {
        style: {
          setProperty: (name: string, value: string) =>
            variables.set(name, value),
        },
      },
      createElement: (tag: string) => {
        if (tag === 'canvas') {
          throw new Error('generic icons should not draw on a canvas');
        }
        return { style: {}, remove: () => undefined };
      },
    },
  };
  return { page: posingAsPage(page), variables, listeners };
}

function decodedSvg(value: string | undefined): string {
  const match = /^url\("data:image\/svg\+xml,([^")]*)"\)$/.exec(value ?? '');
  assert.ok(match, `expected url-safe svg data url, got ${value}`);
  return decodeURIComponent(match[1]);
}

suite('Generic file icons', () => {
  test('encodes the outline of a file and of a folder once for the page as SVG data URLs scaled to device pixels without canvas readbacks, in the muted color of the theme and dimmed as hidden files are', () => {
    const { page, variables } = fakePage({
      color: 'color(srgb 0 0 0 / 0.45)',
      opacity: '0.5',
      ratio: 1.25,
    });
    showGenericIcons(page);
    assert.deepStrictEqual(
      [...variables.keys()]
        .filter((key) => key !== '--device-pixel')
        .toSorted(),
      [
        '--file-icon',
        '--folder-icon',
        '--hidden-file-icon',
        '--hidden-folder-icon',
      ],
    );
    const filePaths = iconOutlines.file
      .map((path) => `<path d="${path}"/>`)
      .join('');
    const folderPaths = iconOutlines.folder
      .map((path) => `<path d="${path}"/>`)
      .join('');
    assert.strictEqual(
      decodedSvg(variables.get('--file-icon')),
      `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="#000000" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" opacity="0.45">${filePaths}</svg>`,
    );
    assert.strictEqual(
      decodedSvg(variables.get('--folder-icon')),
      `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="#000000" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" opacity="0.45">${folderPaths}</svg>`,
    );
    assert.strictEqual(
      decodedSvg(variables.get('--hidden-file-icon')),
      `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="#000000" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" opacity="0.225">${filePaths}</svg>`,
    );
    assert.strictEqual(
      decodedSvg(variables.get('--hidden-folder-icon')),
      `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="#000000" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" opacity="0.225">${folderPaths}</svg>`,
    );
  });

  test('encodes them again once the theme turns dark or light or the display scale changes', () => {
    const look = { color: 'rgb(0, 0, 0)', opacity: '0.5', ratio: 1 };
    const { page, variables, listeners } = fakePage(look);
    const stop = showGenericIcons(page);
    assert.match(
      decodedSvg(variables.get('--file-icon')),
      /width="16" height="16" viewBox="0 0 16 16"/,
    );
    assert.match(decodedSvg(variables.get('--file-icon')), /stroke="#000000"/);
    assert.doesNotMatch(decodedSvg(variables.get('--file-icon')), /opacity=/);
    assert.match(
      decodedSvg(variables.get('--hidden-file-icon')),
      /opacity="0\.5"/,
    );

    look.color = 'rgb(255, 255, 255)';
    listeners.get('(prefers-color-scheme: dark)')?.();
    assert.match(decodedSvg(variables.get('--file-icon')), /stroke="#ffffff"/);

    look.ratio = 1.5;
    listeners.get('(resolution: 1dppx)')?.();
    assert.match(
      decodedSvg(variables.get('--file-icon')),
      /width="24" height="24" viewBox="0 0 16 16"/,
    );

    stop();
    assert.deepStrictEqual([...listeners.keys()], []);
  });

  test('draws the outlines the masks of the other lists cut out of a color, path for path, so a file looks alike in the commander and in a list of git', () => {
    const css = readFileSync(
      join(__dirname, '../../../../shell/page/window.css'),
      'utf8',
    );
    const pathsOf = (name: string) => {
      const image = new RegExp(`--${name}-outline: url\\("([^"]*)"\\)`).exec(
        css,
      );
      return [
        ...decodeURIComponent(image?.[1] ?? '').matchAll(/ d='([^']*)'/g),
      ].map((match) => match[1]);
    };
    assert.deepStrictEqual(
      { file: pathsOf('file'), folder: pathsOf('folder') },
      { file: [...iconOutlines.file], folder: [...iconOutlines.folder] },
    );
    for (const name of ['file', 'folder']) {
      assert.match(
        css,
        new RegExp(
          `--${name}-outline: url\\("[^"]*viewBox='0 0 16 16' fill='none' stroke='black' stroke-width='1.2' stroke-linecap='round' stroke-linejoin='round'`,
        ),
      );
    }
  });
});
