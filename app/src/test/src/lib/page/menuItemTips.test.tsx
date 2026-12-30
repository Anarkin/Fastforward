import * as assert from 'node:assert';
import { renderToStaticMarkup } from 'react-dom/server';
import { suite, test } from 'vitest';
import { MenuItems } from '../../../../lib/page/menuItems';
import { defaultScrolling } from '../../../../lib/page/scrollSettings';
import { noop } from '../../../helpers/fixtures';

suite('Menu item tooltips', () => {
  test('marks cut-only item tooltips to show below only when trimmed, while plain titles show unconditionally', () => {
    const html = renderToStaticMarkup(
      <MenuItems
        scrolling={defaultScrolling}
        items={[
          {
            label: 'A very long commit subject',
            title: 'A very long commit subject',
            titleCut: true,
            onClick: noop,
          },
          {
            label: 'Removed commit',
            title: 'No longer in this repository',
            onClick: noop,
          },
        ]}
        onClose={noop}
      />,
    );
    assert.match(
      html,
      /data-tip="A very long commit subject" data-tip-at="below" data-tip-cut=""/,
    );
    assert.match(
      html,
      /data-tip="No longer in this repository"(?! data-tip-cut)/,
    );
  });
});
