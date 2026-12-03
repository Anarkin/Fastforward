import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { preferredOpening } from '../../../../shell/page/openWith';
import { strings } from '../../../../lib/shared/strings';
import type { PathFacts } from '../../../../lib/shared/pathFacts';

const facts = (
  kind: PathFacts['kind'],
  inRepository = false,
  gitMissing = false,
): PathFacts => ({ kind, inRepository, gitMissing });

suite('Open with', () => {
  test('puts the focus on what a path most likely opens with, so Enter does it: git for a folder of a repository, the commander for any other folder, and the viewer for a file', () => {
    assert.deepStrictEqual(
      [
        preferredOpening(facts('folder', true)),
        preferredOpening(facts('folder', true, true)),
        preferredOpening(facts('folder')),
        preferredOpening(facts('file', true)),
        preferredOpening(facts('inArchive')),
      ],
      [
        strings.commander.openWithGit,
        strings.commander.openWithCommander,
        strings.commander.openWithCommander,
        strings.commander.openWithViewer,
        strings.commander.openWithViewer,
      ],
    );
  });
});
