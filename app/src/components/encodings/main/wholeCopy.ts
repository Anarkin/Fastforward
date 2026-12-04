import { randomUUID } from 'node:crypto';
import { dirname } from 'node:path';
import { fsPromises } from '../../../lib/main/files';

const isFile = async (file: string): Promise<boolean> =>
  (await fsPromises.stat(file).catch(() => undefined))?.isFile() === true;

export async function placeWholeCopy(
  file: string,
  text: string,
): Promise<void> {
  if (await isFile(file)) {
    return;
  }
  await fsPromises.mkdir(dirname(file), { recursive: true });
  const writing = `${file}.${randomUUID()}`;
  await fsPromises.writeFile(writing, text, 'utf8');
  try {
    await fsPromises.rename(writing, file);
  } catch (failure) {
    await fsPromises.rm(writing, { force: true });
    if (!(await isFile(file))) {
      throw failure;
    }
  }
}
