import { strings } from '../../lib/shared/strings';
import type { PathFacts } from '../../lib/shared/pathFacts';

export function preferredOpening({
  kind,
  inRepository,
  gitMissing,
}: PathFacts): string {
  if (kind !== 'folder') {
    return strings.commander.openWithViewer;
  }
  return inRepository && !gitMissing
    ? strings.commander.openWithGit
    : strings.commander.openWithCommander;
}
