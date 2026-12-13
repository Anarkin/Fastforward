import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { strings } from '../../../../../lib/shared/strings';
import { recordedIn } from '../../../../../tools/capture/page/recorder';
import type { OverlayToHost } from '../../../../../tools/capture/shared/protocol';

class FakeRecorder extends EventTarget {
  state = 'inactive';

  constructor(
    readonly mimeType: string,
    private readonly refuses = false,
  ) {
    super();
  }

  start() {
    if (this.refuses) {
      throw new Error('Not now');
    }
    this.state = 'recording';
  }

  stop() {
    this.state = 'inactive';
    this.dispatchEvent(new Event('stop'));
  }

  fail() {
    this.state = 'inactive';
    this.dispatchEvent(new Event('error'));
    this.dispatchEvent(new Event('stop'));
  }

  give(bytes: readonly number[]) {
    this.dispatchEvent(
      Object.assign(new Event('dataavailable'), {
        data: new Blob([Uint8Array.from(bytes)]),
      }),
    );
  }
}

function recording(refused: readonly string[] = []) {
  const made: FakeRecorder[] = [];
  const posted: OverlayToHost[] = [];
  let ended = 0;
  const session = recordedIn(
    [
      { mimeType: 'video/mp4', extension: 'mp4' },
      { mimeType: 'video/webm', extension: 'webm' },
    ],
    ({ mimeType }) => {
      const recorder = new FakeRecorder(mimeType, refused.includes(mimeType));
      made.push(recorder);
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      return recorder as unknown as MediaRecorder;
    },
    {
      post: (message) => posted.push(message),
      beforeStop: () => undefined,
      ended: () => {
        ended += 1;
      },
    },
  );
  return { made, posted, session, ended: () => ended };
}

const eventually = () => new Promise((resolve) => setTimeout(resolve, 20));

suite('Recording the screen in the formats there are', () => {
  test('records in the next format once the encoder of one fails before it gave anything, as H.264 takes no area as large as a 5K screen though it says it is supported', async () => {
    for (const refused of [[], ['video/mp4']]) {
      const { made, posted, session, ended } = recording(refused);
      if (refused.length === 0) {
        made[0]?.fail();
      }
      assert.deepStrictEqual(
        made.map(({ mimeType }) => mimeType),
        ['video/mp4', 'video/webm'],
      );
      assert.strictEqual(ended(), 0);
      made[1]?.give([1, 2]);
      session.stop();
      await eventually();
      assert.deepStrictEqual(posted, [
        { type: 'videoChunk', bytes: Uint8Array.from([1, 2]) },
        { type: 'videoDone', extension: 'webm' },
      ]);
      assert.strictEqual(ended(), 1);
    }
  });

  test('tells that the recording failed once its encoder fails after it gave some of it, past what it gave, and once no format is left', async () => {
    const some = recording();
    some.made[0]?.give([7]);
    some.made[0]?.fail();
    await eventually();
    const failed = {
      type: 'videoFailed',
      reason: strings.capture.videoEncodingFailed,
    };
    assert.deepStrictEqual(some.posted, [
      { type: 'videoChunk', bytes: Uint8Array.from([7]) },
      failed,
    ]);
    assert.strictEqual(some.made.length, 1);
    assert.strictEqual(some.ended(), 1);

    const none = recording();
    none.made[0]?.fail();
    none.made[1]?.fail();
    await eventually();
    assert.deepStrictEqual(none.posted, [failed]);
  });

  test('tells nothing of a recording cancelled', async () => {
    const { made, posted, session, ended } = recording();
    made[0]?.give([1]);
    session.cancel();
    await eventually();
    assert.deepStrictEqual(posted, []);
    assert.strictEqual(ended(), 1);
  });
});
