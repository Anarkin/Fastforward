import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { recoveredOf } from '../../../../../tools/editor/main/editedRecovery';
import { EditedText } from '../../../../../tools/editor/main/editedText';
import { decodedText } from '../../../../../tools/editor/main/textCodec';
import type { RecoveryCopies } from '../../../../../lib/main/recoveryCopies';

function copiesWith(
  key: string,
  copy: unknown,
  dropped: string[] = [],
): RecoveryCopies {
  const left = new Map([[key, copy]]);
  return {
    keep: () => undefined,
    drop: (each) => {
      dropped.push(each);
      left.delete(each);
    },
    peek: (seen) => left.get(seen),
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

  test('drops a copy that holds the text of the file as it is, as one left on disk came back once the file changed outside as edits not saved, and saving them undid the change', () => {
    const dropped: string[] = [];
    const onDisk = new EditedText(decodedText(Buffer.from('same'), 'utf-8'));
    const recovery = copiesWith(
      'editor 1',
      { file: '/a.txt', ...onDisk.shown() },
      dropped,
    );
    assert.strictEqual(recoveredOf(recovery, '1', '/a.txt', onDisk), undefined);
    assert.deepStrictEqual(dropped, ['editor 1']);
  });
});
