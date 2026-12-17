import type { AboutInfo } from '../shared/protocol';
import { strings } from '../../lib/shared/strings';

export function aboutText({
  version,
  development,
  git,
  system,
}: AboutInfo): string {
  return [
    strings.about.version(version, development),
    strings.about.git(git),
    system,
  ].join('\n');
}
