import { fs } from './files';
import * as path from 'node:path';
import { heldRetries, saveFile } from './fileSaving';

export { heldRetries };

export async function writeAtomically(
  file: string,
  text: string,
  retries: readonly number[] = heldRetries,
  beforeCommit?: (target: string) => Promise<void>,
): Promise<void> {
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  await saveFile(file, Buffer.from(text), {
    heldRetries: retries,
    ...(beforeCommit !== undefined && { beforeCommit }),
  });
}
