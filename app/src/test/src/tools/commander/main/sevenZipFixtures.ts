import * as fs from 'node:fs';
import type {
  SevenZip,
  SevenZipRun,
} from '../../../../../tools/commander/main/sevenZip';

export function ran(run: Partial<SevenZipRun>): SevenZip {
  return () =>
    Promise.resolve({ code: 0, output: '', errors: '', ...run } as const);
}

export interface Asked {
  readonly args: readonly string[];
  readonly onOutput: undefined;
  readonly input?: string | undefined;
  readonly cwd?: string | undefined;
  readonly pipeInto?: readonly string[] | undefined;
  readonly signal?: AbortSignal | undefined;
  readonly list?: string | undefined;
}

export const listedBy = (args: readonly string[]) => {
  const list = args
    .find((arg) => arg.startsWith('-i@') || arg.startsWith('@'))
    ?.replace(/^(-i)?@/, '');
  return list === undefined ? {} : { list: fs.readFileSync(list, 'utf8') };
};
