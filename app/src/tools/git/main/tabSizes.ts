import {
  editorConfigOf,
  fileTabSizeOf,
  readEditorConfig,
} from '../../../lib/main/editorConfig';
import { hasGitSegment, repositoryFile } from './files';

const mostFiles = 2000;

export async function tabSizesOf(
  root: string,
  paths: readonly string[],
): Promise<Record<string, number>> {
  const read = new Map<string, Promise<string | undefined>>();
  const reading = (config: string) => {
    let content = read.get(config);
    if (content === undefined) {
      content = readEditorConfig(config);
      read.set(config, content);
    }
    return content;
  };
  const sizes: Record<string, number> = {};
  for (const file of paths.slice(0, mostFiles)) {
    if (hasGitSegment(file)) {
      continue;
    }
    let fullPath: string;
    try {
      fullPath = repositoryFile(root, file);
    } catch {
      continue;
    }
    const size = fileTabSizeOf(await editorConfigOf(fullPath, reading))?.size;
    if (size !== undefined) {
      sizes[file] = size;
    }
  }
  return sizes;
}
