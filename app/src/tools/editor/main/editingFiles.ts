import type { RecoveryCopies } from '../../../lib/main/recoveryCopies';
import { codeOf } from '../../../lib/shared/errors';
import { fs } from '../../../lib/main/files';
import { readWithinLimit } from '../../../lib/main/fileBlocks';
import { isDevicePath } from '../../../lib/main/paths';
import { firstBytes } from '../../../components/encodings/main/encodingDetection';
import type { EditingAccess } from './editingAccess';
import { FileTooLarge, maxEditedBytes } from './editingLoad';
import { NotPutBack, saveFile } from '../../../lib/main/fileSaving';
import { fileStampOf } from '../../../lib/main/fileVersions';
import type { Saved } from '../../../lib/main/fileSaving';
import type { TextDefaults } from './textDefaults';
import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import type { EndingSource } from '../shared/protocol';

export interface EditingFilesAccess {
  readonly watch: (file: string, onChange: () => void) => () => void;
  readonly codePage: () => Promise<TextEncoding>;
  readonly saveEdited?: (
    file: string,
    bytes: Uint8Array,
    overwriteReadOnly: boolean,
  ) => Promise<Saved>;
  readonly readOnlyFile?: (file: string) => boolean;
  readonly editorDefaults?: (
    file: string,
    asksGit: boolean,
  ) => Promise<TextDefaults>;
  readonly editorSources?: (file: string) => Promise<readonly EndingSource[]>;
  readonly readOnlyCopy: (file: string) => boolean;
  readonly copySaved: (file: string) => Promise<boolean>;
  readonly recovery?: RecoveryCopies;
}

export function editingFiles(access: EditingFilesAccess): EditingAccess {
  return {
    readFile: async (file) => {
      const read = await readWithinLimit(file, maxEditedBytes);
      if (read.bytes === undefined) {
        throw new FileTooLarge();
      }
      return read.bytes;
    },
    readStart: firstBytes,
    statFile: async (file) => {
      if (isDevicePath(file)) {
        return { folder: false, isFile: false, size: 0 };
      }
      try {
        const stat = await fs.promises.stat(file);
        return {
          folder: stat.isDirectory(),
          isFile: stat.isFile(),
          size: stat.size,
        };
      } catch (error) {
        if (codeOf(error) === 'ENOENT') {
          return undefined;
        }
        throw error;
      }
    },
    stampOf: (file) => fileStampOf(file, maxEditedBytes),
    watch: (file, onChange) => access.watch(file, onChange),
    saveFile: async (file, bytes, overwriteReadOnly) => {
      const saved = await (
        access.saveEdited ??
        ((edited, written, overwriting) =>
          saveFile(edited, written, {
            overwriteReadOnly: overwriting,
          }))
      )(file, bytes, overwriteReadOnly);
      if (!(await access.copySaved(file))) {
        throw new NotPutBack();
      }
      return saved;
    },
    codePage: () => access.codePage(),
    readOnly: (file) =>
      access.readOnlyFile?.(file) === true || access.readOnlyCopy(file),
    ...(access.editorSources !== undefined && {
      endingSources: access.editorSources,
    }),
    ...(access.editorDefaults !== undefined && {
      textDefaults: access.editorDefaults,
    }),
    ...(access.recovery !== undefined && { recovery: access.recovery }),
  };
}
