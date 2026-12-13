import { randomBytes } from 'node:crypto';
import * as os from 'node:os';
import * as path from 'node:path';
import { fs } from '../../../lib/main/files';
import { storedSizeOf } from '../shared/imageHeader';
import type { MediaMetadataAccess } from './mediaMetadata';

const removing = { force: true, recursive: true, maxRetries: 5 };

export async function withMetadataOf(
  original: Uint8Array,
  rendered: Uint8Array,
  extension: string,
  copyMetadata: NonNullable<MediaMetadataAccess['copyMetadata']>,
): Promise<Uint8Array> {
  const size = storedSizeOf(rendered);
  if (size === undefined) {
    throw new Error('The rendered image has no size.');
  }
  const folder = path.join(
    os.tmpdir(),
    `image-metadata-${randomBytes(8).toString('hex')}`,
  );
  await fs.promises.mkdir(folder, { mode: 0o700 });
  try {
    const from = path.join(folder, `from${extension}`);
    const to = path.join(folder, `to${extension}`);
    await fs.promises.writeFile(from, original);
    await fs.promises.writeFile(to, rendered);
    await copyMetadata(from, to, size, new AbortController().signal);
    return new Uint8Array(await fs.promises.readFile(to));
  } finally {
    await fs.promises.rm(folder, removing).catch(() => undefined);
  }
}
