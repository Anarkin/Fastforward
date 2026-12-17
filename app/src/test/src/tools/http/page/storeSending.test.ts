import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { emptyRequestDraft } from '../../../../../tools/http/shared/model';
import { createHttpStore } from '../../../../../tools/http/page/store';

const sampleResponse = (id: number) => ({
  id,
  status: 200,
  statusText: 'OK',
  headers: [],
  redirects: [],
  durationMs: 1,
  sizeBytes: 1,
  viewSizeBytes: 1,
  binary: false,
  detectedEncoding: undefined,
  contentType: 'text/plain',
  language: 'plaintext',
  canPretty: false,
  pretty: false,
  previewKind: undefined,
  truncated: false,
});

suite('HTTP store sending error transitions', () => {
  test('clears stale response on sending error so retrying does not resurrect an evicted response', () => {
    const store = createHttpStore(() => undefined);
    store.getState().receive({
      type: 'show',
      tab: 'a',
      session: {
        tab: 'a',
        draft: emptyRequestDraft(),
        sending: false,
        response: sampleResponse(1),
      },
    });
    store.getState().receive({
      type: 'sending',
      tab: 'a',
      sending: false,
      error: 'Request failed',
    });
    assert.strictEqual(store.getState().session?.response, undefined);
    assert.strictEqual(store.getState().session?.error, 'Request failed');

    store.getState().receive({
      type: 'sending',
      tab: 'a',
      sending: true,
    });
    assert.strictEqual(store.getState().session?.response, undefined);
    assert.strictEqual(store.getState().session?.error, undefined);

    store.getState().receive({
      type: 'responded',
      tab: 'a',
      kind: 'response',
      response: sampleResponse(2),
    });
    store.getState().setImageZoom('a', { scale: 2, shown: 2 });
    assert.deepStrictEqual(store.getState().imageZooms.get('a'), {
      scale: 2,
      shown: 2,
    });
    store.getState().receive({ type: 'hide' });
    store.getState().receive({
      type: 'sending',
      tab: 'a',
      sending: false,
      error: 'Background error',
    });
    assert.strictEqual(store.getState().imageZooms.get('a'), undefined);
  });
});
