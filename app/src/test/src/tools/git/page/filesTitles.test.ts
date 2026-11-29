import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { comparisonOf } from '../../../../../lib/shared/comparisons';
import { workingTreeHash } from '../../../../../tools/git/shared/protocol';
import {
  filesStatus,
  filesTitle,
  noChangesText,
} from '../../../../../tools/git/page/filesTitles';
import { plainOf } from '../../../../../lib/shared/sentences';
import { hinted, isBullet, isHinted } from '../../../../../lib/page/chipTexts';

const said = (selection: string | undefined, counted: string | undefined) => {
  const status = filesStatus(
    selection,
    counted === undefined ? undefined : hinted(counted, 'Files changed'),
  );
  return status === undefined
    ? undefined
    : status
        .map((part) =>
          isBullet(part) ? '·' : plainOf(isHinted(part) ? part.said : part),
        )
        .join(' ');
};

suite('Files column', () => {
  test('tells in its status how many files changed, then the commit shown or the two compared, by their hashes as names, and the count alone for the uncommitted changes, which their row atop the history already names', () => {
    const hash = '0123456789abcdef0123456789abcdef01234567';
    assert.strictEqual(said(hash, '1'), '· 1 · "0123456"');
    assert.strictEqual(said(hash, undefined), '· "0123456"');
    assert.strictEqual(said(workingTreeHash, '3'), '· 3');
    assert.strictEqual(
      said(comparisonOf(hash, workingTreeHash), '2'),
      '· 2 · "0123456" → uncommitted',
    );
    assert.strictEqual(said(undefined, undefined), undefined);
  });

  test('titles itself with the commit shown or the two compared, as the history names them, as Files while none is, and with nothing for the uncommitted changes, which their row atop the history already names', () => {
    const hash = '0123456789abcdef0123456789abcdef01234567';
    assert.strictEqual(filesTitle(undefined), 'Files');
    assert.strictEqual(filesTitle(hash), '0123456');
    assert.strictEqual(filesTitle(workingTreeHash), '');
    assert.strictEqual(
      filesTitle(comparisonOf(hash, workingTreeHash)),
      '0123456 → uncommitted',
    );
  });

  test('says a commit changed nothing, or that the two compared have the same files', () => {
    const hash = '0123456789abcdef0123456789abcdef01234567';
    assert.strictEqual(noChangesText(undefined, undefined), undefined);
    assert.strictEqual(noChangesText(hash, undefined), 'No changes');
    assert.strictEqual(
      noChangesText(comparisonOf(hash, workingTreeHash), undefined),
      'No differences, both have the same files',
    );
  });

  test('says nothing changed only while no error is shown, as files that could not be listed are none', () => {
    const hash = '0123456789abcdef0123456789abcdef01234567';
    const error = 'fatal: unable to read tree 1234abcd';
    assert.strictEqual(noChangesText(hash, error), undefined);
    assert.strictEqual(
      noChangesText(comparisonOf(hash, workingTreeHash), error),
      undefined,
    );
  });
});
