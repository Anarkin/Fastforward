export const workingTreeHash = 'working-tree';

export const changeAreas = ['staged', 'unstaged'] as const;

export type ChangeArea = (typeof changeAreas)[number];

export const linkMode = '120000';

export const submoduleMode = '160000';

export interface FileChange {
  readonly path: string;
  readonly oldPath: string | undefined;
  readonly status: 'A' | 'M' | 'D' | 'R' | 'C' | 'T' | 'U' | '?';
  readonly insertions: number;
  readonly deletions: number;
  readonly bytes?: number;
  readonly uncounted?: boolean;
  readonly id?: string;
  readonly link?: true;
  readonly submodule?: true;
  readonly conflict?: true;
}
