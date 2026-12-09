import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import type { RefInfo } from '../../../../../tools/git/shared/protocol';
import {
  checkoutCommit,
  checkoutRef,
} from '../../../../../tools/git/page/checkout';

const refs: RefInfo[] = [
  { kind: 'branch', name: 'main', commit: 'aaaaaaaa' },
  { kind: 'remote', name: 'origin/main', remote: 'origin', commit: 'aaaaaaaa' },
  {
    kind: 'remote',
    name: 'origin/feature',
    remote: 'origin',
    commit: 'aaaaaaaa',
  },
  { kind: 'tag', name: 'v1', commit: 'aaaaaaaa' },
  { kind: 'branch', name: 'fix', commit: 'bbbbbbbb' },
  { kind: 'remote', name: 'origin/fix', remote: 'origin', commit: 'aaaaaaaa' },
];

const remote = (name: string) => ({ kind: 'remote' as const, name });

suite('Checkout options', () => {
  test('checks out a ref by its kind and name alone, disabling the checked-out branch and its matching remote', () => {
    assert.deepStrictEqual(
      [
        checkoutRef({ kind: 'branch', name: 'main' }, refs, 'main', undefined),
        checkoutRef(remote('origin/feature'), refs, 'main', undefined),
        checkoutRef(remote('origin/fix'), refs, 'main', undefined),
        checkoutRef(remote('origin/main'), refs, 'main', undefined),
        checkoutRef({ kind: 'tag', name: 'v1' }, refs, 'main', undefined),
      ].map((option) => [option.target, option.disabled]),
      [
        [{ kind: 'branch', name: 'main' }, true],
        [remote('origin/feature'), false],
        [remote('origin/fix'), false],
        [remote('origin/main'), true],
        [{ kind: 'tag', name: 'v1' }, false],
      ],
    );
  });

  test('offers a remote branch whose checked-out local branch is elsewhere', () => {
    assert.strictEqual(
      checkoutRef(remote('origin/fix'), refs, 'fix', undefined).disabled,
      false,
    );
    assert.strictEqual(
      checkoutRef(remote('origin/main'), refs, 'main', undefined).disabled,
      true,
    );
  });

  test('knows the local branch of a remote branch of a remote with a slash in its name', () => {
    const forked: RefInfo[] = [
      { kind: 'branch', name: 'main', commit: 'aaaaaaaa' },
      {
        kind: 'remote',
        name: 'team/fork/main',
        remote: 'team/fork',
        commit: 'aaaaaaaa',
      },
    ];
    assert.strictEqual(
      checkoutRef(remote('team/fork/main'), forked, 'main', undefined).disabled,
      true,
    );
    assert.strictEqual(
      checkoutRef(remote('team/fork/main'), forked, 'other', undefined)
        .disabled,
      false,
    );
  });

  test('checks out a commit unless it is the detached HEAD', () => {
    assert.deepStrictEqual(checkoutCommit('cccccccc', undefined), {
      target: { kind: 'commit', hash: 'cccccccc' },
      disabled: false,
    });
    assert.strictEqual(checkoutCommit('cccccccc', 'cccccccc').disabled, true);
  });

  test("checks out a remote's tag as its commit, as git keeps no ref for it", () => {
    const withRemoteTag: RefInfo[] = [
      ...refs,
      {
        kind: 'remote-tag',
        name: 'origin/v1',
        remote: 'origin',
        commit: 'aaaaaaaa',
      },
    ];
    const ref = { kind: 'remote-tag' as const, name: 'origin/v1' };
    assert.deepStrictEqual(checkoutRef(ref, withRemoteTag, 'main', undefined), {
      target: { kind: 'commit', hash: 'aaaaaaaa' },
      disabled: false,
    });
    assert.strictEqual(
      checkoutRef(ref, withRemoteTag, undefined, 'aaaaaaaa').disabled,
      true,
    );
  });

  test('greys out a tag on the detached HEAD, as checking it out changes nothing', () => {
    assert.strictEqual(
      checkoutRef({ kind: 'tag', name: 'v1' }, refs, undefined, 'aaaaaaaa')
        .disabled,
      true,
    );
    assert.strictEqual(
      checkoutRef({ kind: 'tag', name: 'v1' }, refs, undefined, 'bbbbbbbb')
        .disabled,
      false,
    );
  });

  test("greys out a bookmarked ref that doesn't exist anymore", () => {
    for (const ref of [
      { kind: 'branch' as const, name: 'deleted' },
      remote('origin/deleted'),
      { kind: 'tag' as const, name: 'v0' },
    ]) {
      assert.strictEqual(
        checkoutRef(ref, refs, 'main', undefined).disabled,
        true,
      );
    }
  });
});
