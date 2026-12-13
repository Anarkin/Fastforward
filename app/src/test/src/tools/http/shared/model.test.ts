import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  emptyRequestDraft,
  withoutFile,
  type MultipartRow,
} from '../../../../../tools/http/shared/model';
import { createHttpStore } from '../../../../../tools/http/page/store';

const included: MultipartRow = {
  id: 'p',
  enabled: true,
  name: 'doc',
  kind: 'file',
  value: 'C:/Work/doc.json',
  contentType: '',
  fileName: 'doc.json',
  inferFileName: true,
  fileVariables: true,
};

suite('Rows of a multipart body', () => {
  test('forget all that was of the file before once another is chosen, its variables too, as a picture chosen for a part read with them was sent as broken text', () => {
    assert.deepStrictEqual(withoutFile(included), {
      id: 'p',
      enabled: true,
      name: 'doc',
      kind: 'file',
      value: 'C:/Work/doc.json',
      contentType: '',
    });

    const draft = emptyRequestDraft();
    const store = createHttpStore(() => undefined);
    store.getState().receive({
      type: 'show',
      tab: 't',
      session: {
        tab: 't',
        draft: {
          ...draft,
          body: { ...draft.body, kind: 'multipart', multipart: [included] },
        },
        sending: false,
      },
    });
    store.getState().receive({
      type: 'partFileChosen',
      tab: 't',
      rowId: 'p',
      file: 'C:/Uploads/photo.png',
      fileName: 'photo.png',
    });
    assert.deepStrictEqual(store.getState().session?.draft.body.multipart, [
      {
        ...withoutFile(included),
        value: 'C:/Uploads/photo.png',
        fileName: 'photo.png',
      },
    ]);
  });
});
