import * as assert from 'node:assert';
import { renderToStaticMarkup } from 'react-dom/server';
import { suite, test } from 'vitest';
import { VideoPane } from '../../../../../tools/viewer/page/videoView';

suite('VideoPane', () => {
  test('renders video controls with real-size class when realSize or explicit scale is set', () => {
    const fitted = renderToStaticMarkup(
      <VideoPane url="/viewer-file?tab=1&file=clip.mp4&version=v1" />,
    );
    assert.match(fitted, /class="image-pane viewer-video"/);
    assert.match(fitted, /class="viewer-video-player"/);
    assert.match(fitted, /controls=""/);
    assert.match(fitted, /preload="metadata"/);

    const real = renderToStaticMarkup(
      <VideoPane
        url="/viewer-file?tab=1&file=clip.mp4&version=v1"
        sizing={{
          vector: false,
          realSize: true,
          onRealSize: () => undefined,
          onShown: () => undefined,
        }}
      />,
    );
    assert.match(real, /class="viewer-video-player real-size"/);
  });
});
