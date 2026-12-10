import * as assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { suite, test } from 'vitest';
import { AppIcon } from '../../../../shell/page/appIcon';
import { stylesheet } from '../../../helpers/pageSources';

function attributesOf(raw: string): Record<string, string> {
  return Object.fromEntries(
    [...raw.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [
      name ?? '',
      value ?? '',
    ]),
  );
}

function gradientsOf(svg: string) {
  return Object.fromEntries(
    [
      ...svg.matchAll(
        /<linearGradient\b([^>]*?)>([\s\S]*?)<\/linearGradient>/g,
      ),
    ].map(([, rawAttrs, body]) => {
      const { id, ...rest } = attributesOf(rawAttrs ?? '');
      const stops = [...(body ?? '').matchAll(/<stop\b([^>]*?)\/?>/g)].map(
        ([, stopAttrs]) => attributesOf(stopAttrs ?? ''),
      );
      return [id ?? '', { ...rest, stops }];
    }),
  );
}

function drawingOf(svg: string) {
  const gradients = gradientsOf(svg);
  return {
    viewBox: /viewBox="([^"]*)"/.exec(svg)?.[1],
    shapes: [
      ...svg.matchAll(/<(rect|line|circle|path|polyline)\b([^>]*?)\/?>/g),
    ].map(([, tag, attributes]) => {
      const parsed = attributesOf(attributes ?? '');
      const reference = /^url\(#([^)]+)\)$/.exec(parsed['fill'] ?? '')?.[1];
      if (reference === undefined) {
        return { tag, attributes: parsed };
      }
      const { fill: _, ...rest } = parsed;
      const fillGradient = gradients[reference];
      assert.ok(fillGradient !== undefined, `missing gradient ${reference}`);
      return {
        tag,
        attributes: rest,
        fillGradient,
      };
    }),
  };
}

suite('App icon', () => {
  test('draws the same icon as build/icon.svg, the disc the taskbar, the Dock and the desktop show, so it looks alike in every place', () => {
    assert.deepStrictEqual(
      drawingOf(renderToStaticMarkup(<AppIcon size={480} />)),
      drawingOf(
        readFileSync(join(__dirname, '../../../../../build/icon.svg'), 'utf8'),
      ),
    );
  });

  test('draws the icon as an SVG on as many units as the device pixels it takes, as the browser puts an SVG on whole device pixels itself, the edges between its bands on whole ones of them, so none blends two bands', () => {
    const { viewBox, shapes } = drawingOf(
      renderToStaticMarkup(<AppIcon size={16} />),
    );
    assert.strictEqual(viewBox, '0 0 16 16');
    assert.match(shapes.at(-1)?.attributes['y'] ?? '', /^\d+$/);
  });

  test('sizes the icon of the title bar as --app-icon-size of the stylesheet does', () => {
    const [, size] = /--app-icon-size: (\d+)px;/.exec(stylesheet()) ?? [];
    assert.match(
      renderToStaticMarkup(<AppIcon />),
      new RegExp(
        `^<svg class="title-bar-icon" width="${size}" height="${size}"`,
      ),
    );
  });
});
