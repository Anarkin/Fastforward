import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { plainOf } from '../../../../../lib/shared/sentences';
import { maxRefName } from '../../../../../tools/git/shared/protocol';
import {
  createBranchProblem,
  createTagProblem,
  ignoresRefCase,
  isValidRemoteBranchName,
  isValidRemoteTagName,
  refNameProblem,
  renameBranchProblem,
} from '../../../../../tools/git/shared/refValidation';

const problemText = (problem: ReturnType<typeof refNameProblem>) =>
  problem === undefined ? undefined : plainOf(problem);

suite('Ref validation', () => {
  test('accepts valid branch and tag names and rejects invalid git ref names', () => {
    for (const valid of [
      'main',
      'feature/login',
      'v1.2.3-rc.1',
      'release/2026_12',
      'a@b',
      'fix+1',
      'HEAD-copy',
    ]) {
      assert.strictEqual(refNameProblem(valid, 'branch'), undefined);
      assert.strictEqual(refNameProblem(valid, 'tag'), undefined);
    }

    assert.strictEqual(refNameProblem('HEAD', 'tag'), undefined);
    assert.notStrictEqual(refNameProblem('HEAD', 'branch'), undefined);

    for (const bad of [
      '',
      'x'.repeat(maxRefName + 1),
      '-leading',
      '/leading',
      'trailing/',
      'double//slash',
      '.hidden',
      'dir/.hidden',
      'foo.lock',
      'dir/foo.lock/bar',
      'a..b',
      'a@{b}',
      'trailing.',
      'has space',
      'has\ttab',
      'has\x01ctrl',
      'has~tilde',
      'has^caret',
      'has:colon',
      'has?question',
      'has*star',
      'has[bracket',
      'has\\backslash',
      '@',
    ]) {
      assert.notStrictEqual(
        refNameProblem(bad, 'branch'),
        undefined,
        `expected branch name ${JSON.stringify(bad)} to be rejected`,
      );
      assert.notStrictEqual(
        refNameProblem(bad, 'tag'),
        undefined,
        `expected tag name ${JSON.stringify(bad)} to be rejected`,
      );
    }
  });

  test('detects exact, case-insensitive, and slash-prefix collisions on branch creation', () => {
    const existing = ['main', 'feature/api'];
    assert.match(
      problemText(createBranchProblem('main', existing, false)) ?? '',
      /already exists/,
    );
    assert.strictEqual(createBranchProblem('Main', existing, false), undefined);
    assert.match(
      problemText(createBranchProblem('Main', existing, true)) ?? '',
      /differs only by case/,
    );
    assert.match(
      problemText(createBranchProblem('feature', existing, false)) ?? '',
      /conflicts with/,
    );
    assert.match(
      problemText(createBranchProblem('feature/api/v2', existing, false)) ?? '',
      /conflicts with/,
    );
    assert.match(
      problemText(createBranchProblem('Feature/API/v2', existing, true)) ?? '',
      /conflicts with/,
    );
    assert.strictEqual(
      createBranchProblem('feature/ui', existing, true),
      undefined,
    );
  });

  test('allows case-only rename and hierarchy move of the same branch while blocking other collisions', () => {
    const existing = ['Fix', 'main', 'topic/a'];
    assert.strictEqual(
      renameBranchProblem('Fix', 'Fix', existing, true),
      undefined,
    );
    assert.strictEqual(
      renameBranchProblem('fix', 'Fix', existing, true),
      undefined,
    );
    assert.strictEqual(
      renameBranchProblem('Fix/sub', 'Fix', existing, true),
      undefined,
    );
    assert.match(
      problemText(renameBranchProblem('MAIN', 'Fix', existing, true)) ?? '',
      /differs only by case/,
    );
    assert.strictEqual(
      renameBranchProblem('MAIN', 'Fix', existing, false),
      undefined,
    );
    assert.match(
      problemText(renameBranchProblem('topic', 'Fix', existing, true)) ?? '',
      /conflicts with/,
    );
  });

  test('detects tag collisions and platform case sensitivity', () => {
    const existing = ['v1.0', 'release/v2'];
    assert.match(
      problemText(createTagProblem('v1.0', existing, false)) ?? '',
      /already exists/,
    );
    assert.match(
      problemText(createTagProblem('V1.0', existing, true)) ?? '',
      /differs only by case/,
    );
    assert.strictEqual(createTagProblem('V1.0', existing, false), undefined);
    assert.match(
      problemText(createTagProblem('release', existing, false)) ?? '',
      /conflicts with/,
    );
    assert.strictEqual(ignoresRefCase('win32'), true);
    assert.strictEqual(ignoresRefCase('darwin'), true);
    assert.strictEqual(ignoresRefCase('linux'), false);
    assert.strictEqual(ignoresRefCase(undefined), false);
    assert.strictEqual(isValidRemoteTagName('-legacy'), true);
    assert.strictEqual(isValidRemoteTagName('v1.0'), true);
    assert.strictEqual(isValidRemoteTagName('bad space'), false);
    assert.strictEqual(isValidRemoteTagName(''), false);
    assert.strictEqual(isValidRemoteBranchName('-legacy'), true);
    assert.strictEqual(isValidRemoteBranchName('HEAD'), false);
    assert.strictEqual(isValidRemoteBranchName('bad space'), false);
  });
});
