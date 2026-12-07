import type { ToHost, ToWebview } from './protocol';
import type { DropFiles } from './tools';
import type { CellReport } from './cellGrid';

export interface Bridge<DroppedFile = unknown> {
  readonly platform: string;
  readonly name: string;
  post(message: ToHost): void;
  dropFiles: DropFiles<DroppedFile>;
  setWindowButtonColor(color: string): void;
  setCellGrid(grid: CellReport | undefined): void;
  showWindow(): void;
  listen(handler: (message: ToWebview) => void): () => void;
  listenMaximized(handler: (maximized: boolean) => void): () => void;
}

export const appNameSwitch = '--shown-app-name=';
