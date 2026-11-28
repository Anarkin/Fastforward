import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  Backlog,
  flowLimits,
} from '../../../../../tools/terminal/main/flowControl';

suite('Flow control of the terminal', () => {
  test('holds a shell once its page is behind by more than 100,000 characters and lets it go once it is behind by fewer than 10,000, the limits the app ships with that every other test overrides', () => {
    const backlog = new Backlog(flowLimits);
    backlog.sent(100_000);
    assert.strictEqual(backlog.full, false);
    backlog.sent(1);
    assert.strictEqual(backlog.full, true);
    backlog.taken(90_001);
    assert.strictEqual(backlog.drained, false);
    backlog.taken(1);
    assert.strictEqual(backlog.drained, true);
  });
});
