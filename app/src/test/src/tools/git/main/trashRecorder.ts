import * as fs from 'node:fs';

export function trashRecorder() {
  const trashed: string[] = [];
  const trashItem = async (file: string) => {
    trashed.push(file);
    await fs.promises.rm(file, { recursive: true, force: true });
  };
  return { trashed, trashItem };
}
