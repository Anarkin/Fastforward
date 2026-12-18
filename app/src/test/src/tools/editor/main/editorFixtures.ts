import * as path from 'node:path';
import type { RecoveryCopies } from '../../../../../lib/main/recoveryCopies';
import type { EditingAccess } from '../../../../../tools/editor/main/editingAccess';
import { EditorTool } from '../../../../../tools/editor/main/tool';
import { fakeShell } from '../../commander/main/fakeShell';
import { EditorPage } from './editingFixtures';

export function editor({
  viewedCopies = [],
  recovery,
  saveFolder = path.resolve('/saves'),
  now,
  textDefaults,
}: {
  readonly viewedCopies?: readonly string[];
  readonly recovery?: RecoveryCopies;
  readonly saveFolder?: string;
  readonly now?: Date;
  readonly textDefaults?: EditingAccess['textDefaults'];
} = {}) {
  const closing = { now: false };
  const saved: string[] = [];
  const viewed: [string, unknown][] = [];
  const compared: string[] = [];
  const closed: string[] = [];
  const events: string[] = [];
  const watched: string[] = [];
  const watchers = new Map<string, () => void>();
  const tool = new EditorTool({
    watch: (file, onChange) => {
      watched.push(file);
      watchers.set(file, onChange);
      return () => {
        events.push(`unwatch:${file}`);
      };
    },
    codePage: () => Promise.resolve('windows-1252'),
    closesBrackets: () => closing.now,
    viewedCopy: (file) => viewedCopies.includes(file),
    readOnlyCopy: (file) => viewedCopies.includes(file),
    copySaved: (file) => {
      saved.push(file);
      return Promise.resolve(true);
    },
    viewEdited: (_page, file, start) => {
      viewed.push([file, start]);
      return Promise.resolve();
    },
    compareHistory: (_page, file) => {
      compared.push(file);
      return Promise.resolve();
    },
    closed: (file) => {
      closed.push(file);
      events.push(`closed:${file}`);
    },
    ...(recovery !== undefined && { recovery }),
    ...(textDefaults !== undefined && { editorDefaults: textDefaults }),
    saveFolder: () => saveFolder,
    ...(now !== undefined && { now: () => now }),
  });
  const page = new EditorPage();
  const { shell, tabs, notices, edited, tabsOpened, tabsPosted } =
    fakeShell(page);
  tool.attach(shell);
  return {
    tool,
    page,
    tabs,
    notices,
    edited,
    tabsOpened,
    tabsPosted,
    closing,
    saved,
    viewed,
    compared,
    closed,
    events,
    watched,
    watchers,
  };
}
