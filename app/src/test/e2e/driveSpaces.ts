import { strings } from '../../lib/shared/strings';

const gigabytes = 1024 ** 3;

const driveSpace = new RegExp(
  `^${strings.commander
    .driveSpace(3 * gigabytes, 7 * gigabytes)
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace('3', '[\\d.,]+')
    .replace('7', '[\\d.,]+')}$`,
);

const newline = '\n';

export function spaceAsLeft(now: string, left: string): string {
  const spacesLeft = left
    .split(newline)
    .filter((line) => driveSpace.test(line));
  let index = 0;
  return now
    .split(newline)
    .map((line) => {
      if (!driveSpace.test(line)) {
        return line;
      }
      const before = spacesLeft[index];
      index += 1;
      return before ?? line;
    })
    .join(newline);
}
