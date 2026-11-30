import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { recoveredOf } from '../../../../../tools/editor/main/editedRecovery';
import type { RecoveryCopies } from '../../../../../lib/main/recoveryCopies';

function copiesWith(key: string, copy: unknown): RecoveryCopies {
  const left = new Map([[key, copy]]);
  return {
    keep: () => undefined,
    drop: (dropped) => {
      left.delete(dropped);
    },
    take: (taken) => {
      const found = left.get(taken);
      left.delete(taken);
      return found;
    },
    flush: () => Promise.resolve(),
  };
}

suite('Edits recovered after a restart', () => {
  test('keeps the copy of a file that could not be read, to recover once it can be, as a locked file or a share not yet connected at the start used up the copy and lost the edits', () => {
    const recovery = copiesWith('editor 1', { file: '/a.txt', text: 'edited' });
    assert.strictEqual(
      recoveredOf(recovery, '1', '/a.txt', undefined),
      undefined,
    );
    assert.notStrictEqual(recovery.take('editor 1'), undefined);
  });
});
