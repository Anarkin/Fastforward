import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fsPromises } from '../../../lib/main/files';
import { brand } from '../../../lib/shared/brand';

export interface OutsideGit {
  readonly cwd: string;
  readonly ceiling: string;
}

export async function withOutsideGit<Result>(
  run: (outside: OutsideGit) => Promise<Result>,
): Promise<Result> {
  const created = await fsPromises.mkdtemp(
    join(tmpdir(), `${brand.slug}-diff-`),
  );
  try {
    await fsPromises.chmod(created, 0o700).catch(() => undefined);
    const cwd = await fsPromises.realpath(created);
    return await run({ cwd, ceiling: dirname(cwd) });
  } finally {
    await fsPromises
      .rm(created, { recursive: true, force: true })
      .catch(() => undefined);
  }
}
