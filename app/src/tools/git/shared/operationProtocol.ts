import { pathAskedSchema } from '../../../components/diff/shared/protocol';
import {
  count,
  decoderSchema,
  flag,
  kinded,
  oneOf,
  optional,
  tagged,
  text,
  typed,
  type Decoded,
} from '../../../lib/shared/schema';

export const maxRefName = 512;
export const maxTagMessage = 65_536;
export const maxStashMessage = 1024;

const inProgressKinds = ['merge', 'rebase', 'cherry-pick', 'revert'] as const;

export type InProgressKind = (typeof inProgressKinds)[number];

const operationSteps = ['continue', 'skip', 'abort'] as const;

export type OperationStep = (typeof operationSteps)[number];

const mergeModes = ['default', 'no-ff', 'squash'] as const;

export type MergeMode = (typeof mergeModes)[number];

const rebaseModes = ['default', 'autostash'] as const;

export type RebaseMode = (typeof rebaseModes)[number];

const resetModes = ['soft', 'mixed', 'hard'] as const;

export type ResetMode = (typeof resetModes)[number];

const conflictSides = ['ours', 'theirs'] as const;

export type ConflictSide = (typeof conflictSides)[number];

const stashModes = ['all', 'staged'] as const;

export type StashMode = (typeof stashModes)[number];

const dirtyCheckoutActions = ['stash', 'stash-and-pop'] as const;

export type DirtyCheckoutAction = (typeof dirtyCheckoutActions)[number];

const worktreeAddModes = ['existing', 'new', 'detach'] as const;

export type WorktreeAddMode = (typeof worktreeAddModes)[number];

const carryCheckoutTargetDecoder = tagged(
  'kind',
  kinded('branch', { name: text({ max: maxRefName }) }),
  kinded('remote', { name: text({ max: maxRefName }) }),
  kinded('tag', { name: text({ max: maxRefName }) }),
  kinded('commit', { hash: text({ max: 64 }) }),
  kinded('newBranch', {
    name: text({ max: maxRefName }),
    commit: text({ max: 64 }),
  }),
);

export type CarryCheckoutTarget = Decoded<typeof carryCheckoutTargetDecoder>;

const historyTargetDecoder = tagged(
  'kind',
  kinded('branch', { name: text({ max: maxRefName }) }),
  kinded('remote', { name: text({ max: maxRefName }) }),
  kinded('tag', { name: text({ max: maxRefName }) }),
  kinded('commit', { hash: text({ max: 64 }) }),
);

export type HistoryTarget = Decoded<typeof historyTargetDecoder>;

export const operationTabVariants = [
  typed('finishOperation', {
    root: text(),
    kind: oneOf(inProgressKinds),
    step: oneOf(operationSteps),
  }),
  typed('createBranch', {
    root: text(),
    name: text({ max: maxRefName }),
    commit: text({ max: 64 }),
    checkout: flag(),
    request: optional(count({ min: 1, integer: true })),
  }),
  typed('renameBranch', {
    root: text(),
    name: text({ max: maxRefName }),
    to: text({ max: maxRefName }),
  }),
  typed('deleteBranch', {
    root: text(),
    name: text({ max: maxRefName }),
    force: optional(flag()),
  }),
  typed('deleteRemoteBranch', {
    root: text(),
    remote: text({ max: maxRefName }),
    name: text({ max: maxRefName }),
  }),
  typed('createTag', {
    root: text(),
    name: text({ max: maxRefName }),
    commit: text({ max: 64 }),
    message: optional(text({ max: maxTagMessage })),
    request: optional(count({ min: 1, integer: true })),
  }),
  typed('deleteTag', {
    root: text(),
    name: text({ max: maxRefName }),
  }),
  typed('deleteRemoteTag', {
    root: text(),
    remote: text({ max: maxRefName }),
    name: text({ max: maxRefName }),
  }),
  typed('createStash', {
    root: text(),
    mode: oneOf(stashModes),
    message: optional(text({ max: maxStashMessage })),
    includeUntracked: flag(),
    keepIndex: flag(),
    request: optional(count({ min: 1, integer: true })),
  }),
  typed('applyStash', {
    root: text(),
    name: text({ max: 64 }),
    commit: text({ max: 64 }),
  }),
  typed('popStash', {
    root: text(),
    name: text({ max: 64 }),
    commit: text({ max: 64 }),
  }),
  typed('dropStash', {
    root: text(),
    name: text({ max: 64 }),
    commit: text({ max: 64 }),
  }),
  typed('stashBranch', {
    root: text(),
    name: text({ max: maxRefName }),
    stashName: text({ max: 64 }),
    stashCommit: text({ max: 64 }),
    request: optional(count({ min: 1, integer: true })),
  }),
  typed('carryCheckout', {
    root: text(),
    target: decoderSchema(carryCheckoutTargetDecoder),
    action: oneOf(dirtyCheckoutActions),
  }),
  typed('merge', {
    root: text(),
    target: decoderSchema(historyTargetDecoder),
    mode: oneOf(mergeModes),
  }),
  typed('rebase', {
    root: text(),
    target: decoderSchema(historyTargetDecoder),
    mode: oneOf(rebaseModes),
  }),
  typed('cherryPick', {
    root: text(),
    commit: text({ max: 64 }),
  }),
  typed('revert', {
    root: text(),
    commit: text({ max: 64 }),
  }),
  typed('reset', {
    root: text(),
    commit: text({ max: 64 }),
    mode: oneOf(resetModes),
  }),
  typed('resolveConflict', {
    root: text(),
    path: pathAskedSchema,
    side: oneOf(conflictSides),
  }),
  typed('chooseWorktreeFolder', {
    root: text(),
    folder: optional(text()),
  }),
  typed('checkWorktreeTarget', {
    root: text(),
    folder: text(),
    name: text(),
  }),
  typed('addWorktree', {
    root: text(),
    folder: text(),
    name: text(),
    mode: oneOf(worktreeAddModes),
    commit: optional(text({ max: 64 })),
    branch: optional(text({ max: maxRefName })),
    trackRemote: optional(text({ max: maxRefName })),
    switchTo: flag(),
    request: optional(count({ min: 1, integer: true })),
  }),
  typed('removeWorktree', {
    root: text(),
    targetRoot: text(),
    force: optional(flag()),
  }),
] as const;
