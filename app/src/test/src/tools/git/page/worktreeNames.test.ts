import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  folderNameOf,
  parentFolderOf,
  remoteBranchShortName,
  suggestedWorktreeName,
} from '../../../../../tools/git/page/worktreeNames';

suite('Worktree names and paths', () => {
  test('extracts parent folder and folder name across POSIX, Windows, drive roots, and UNC shares', () => {
    assert.strictEqual(parentFolderOf('/code/myapp'), '/code');
    assert.strictEqual(parentFolderOf('/code/myapp/'), '/code');
    assert.strictEqual(parentFolderOf('/myapp'), '/');
    assert.strictEqual(parentFolderOf('/'), '/');
    assert.strictEqual(parentFolderOf('C:\\Code\\myapp'), 'C:\\Code');
    assert.strictEqual(parentFolderOf('C:\\Code\\myapp\\'), 'C:\\Code');
    assert.strictEqual(parentFolderOf('C:\\myapp'), 'C:\\');
    assert.strictEqual(parentFolderOf('C:\\'), 'C:\\');
    assert.strictEqual(
      parentFolderOf('\\\\server\\share\\repo'),
      '\\\\server\\share',
    );
    assert.strictEqual(
      parentFolderOf('\\\\server\\share'),
      '\\\\server\\share',
    );
    assert.strictEqual(folderNameOf('/code/myapp/'), 'myapp');
    assert.strictEqual(folderNameOf('C:\\Code\\myapp\\'), 'myapp');
  });

  test('strips remote prefix and builds safe suggested worktree folder names', () => {
    assert.strictEqual(
      remoteBranchShortName('origin/feature/x', 'origin'),
      'feature/x',
    );
    assert.strictEqual(
      remoteBranchShortName('team/fork/feature', 'team/fork'),
      'feature',
    );
    assert.strictEqual(remoteBranchShortName('origin/main', undefined), 'main');
    assert.strictEqual(
      suggestedWorktreeName('myapp', 'feature/auth-fix'),
      'myapp-feature-auth-fix',
    );
    assert.strictEqual(
      suggestedWorktreeName('myapp', 'a1b2c3d'),
      'myapp-a1b2c3d',
    );
    assert.strictEqual(suggestedWorktreeName('myapp', '   '), '');
    assert.strictEqual(suggestedWorktreeName('', 'CON'), '');
  });
});
