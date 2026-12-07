import { historyField } from '@codemirror/commands';
import { ChangeSet, StateEffect, type EditorState } from '@codemirror/state';
import {
  endingEffectFromJson,
  endingEffectToJson,
  type SerializedEndingEffect,
} from './endings';
import {
  keptEffectFromJson,
  keptEffectToJson,
  type SerializedKeptEffect,
} from './undecodedBytes';

type SerializedEffect = SerializedEndingEffect | SerializedKeptEffect;

interface BranchEffects {
  readonly at: number;
  readonly effects: readonly SerializedEffect[];
}

export interface SerializedHistoryEffects {
  readonly done?: readonly BranchEffects[];
  readonly undone?: readonly BranchEffects[];
}

function serializedEffect(
  effect: StateEffect<unknown>,
): SerializedEffect | undefined {
  return endingEffectToJson(effect) ?? keptEffectToJson(effect);
}

function restoredEffect(value: unknown): StateEffect<unknown> {
  const effect = endingEffectFromJson(value) ?? keptEffectFromJson(value);
  if (effect === undefined) {
    throw new RangeError('Unknown history effect');
  }
  return effect;
}

function branchOf(
  history: unknown,
  name: 'done' | 'undone',
): unknown[] | undefined {
  if (typeof history !== 'object' || history === null) {
    return undefined;
  }
  const branch: unknown = Reflect.get(history, name);
  return Array.isArray(branch) ? branch : undefined;
}

function effectsOfEvent(event: unknown): readonly StateEffect<unknown>[] {
  if (typeof event !== 'object' || event === null) {
    return [];
  }
  const effects: unknown = Reflect.get(event, 'effects');
  return Array.isArray(effects)
    ? effects.filter(
        (effect): effect is StateEffect<unknown> =>
          effect instanceof StateEffect,
      )
    : [];
}

function branchToJson(branch: readonly unknown[]): BranchEffects[] {
  const saved: BranchEffects[] = [];
  for (let at = 0; at < branch.length; at += 1) {
    const effects = effectsOfEvent(branch[at]).flatMap((effect) => {
      const json = serializedEffect(effect);
      return json === undefined ? [] : [json];
    });
    if (effects.length > 0) {
      saved.push({ at, effects });
    }
  }
  return saved;
}

export function historyEffectsToJson(
  state: EditorState,
): SerializedHistoryEffects | undefined {
  const history = state.field(historyField, false);
  const doneBranch = branchOf(history, 'done');
  const undoneBranch = branchOf(history, 'undone');
  if (doneBranch === undefined || undoneBranch === undefined) {
    return undefined;
  }
  const done = branchToJson(doneBranch);
  const undone = branchToJson(undoneBranch);
  if (done.length === 0 && undone.length === 0) {
    return undefined;
  }
  return {
    ...(done.length > 0 && { done }),
    ...(undone.length > 0 && { undone }),
  };
}

function restoreBranch(branch: readonly unknown[], saved: unknown): void {
  if (saved === undefined) {
    return;
  }
  if (!Array.isArray(saved)) {
    throw new RangeError('Invalid history effects branch');
  }
  const seen = new Set<number>();
  for (const entry of saved) {
    if (typeof entry !== 'object' || entry === null) {
      throw new RangeError('Invalid history effects entry');
    }
    const at: unknown = Reflect.get(entry, 'at');
    const effects: unknown = Reflect.get(entry, 'effects');
    if (
      typeof at !== 'number' ||
      !Number.isSafeInteger(at) ||
      at < 0 ||
      at >= branch.length ||
      seen.has(at) ||
      !Array.isArray(effects)
    ) {
      throw new RangeError('Invalid history effects index');
    }
    seen.add(at);
    const event = branch[at];
    if (
      typeof event !== 'object' ||
      event === null ||
      !(Reflect.get(event, 'changes') instanceof ChangeSet) ||
      !Array.isArray(Reflect.get(event, 'effects'))
    ) {
      throw new RangeError('Unexpected history event shape');
    }
    if (!Reflect.set(event, 'effects', effects.map(restoredEffect))) {
      throw new RangeError('Could not restore history effects');
    }
  }
}

export function restoreHistoryEffects(state: EditorState, kept: unknown): void {
  if (typeof kept !== 'object' || kept === null) {
    return;
  }
  const saved: unknown = Reflect.get(kept, 'historyEffects');
  if (saved === undefined) {
    return;
  }
  if (typeof saved !== 'object' || saved === null || Array.isArray(saved)) {
    throw new RangeError('Invalid historyEffects');
  }
  const history = state.field(historyField, false);
  const doneBranch = branchOf(history, 'done');
  const undoneBranch = branchOf(history, 'undone');
  if (doneBranch === undefined || undoneBranch === undefined) {
    throw new RangeError('Missing history field');
  }
  restoreBranch(doneBranch, Reflect.get(saved, 'done'));
  restoreBranch(undoneBranch, Reflect.get(saved, 'undone'));
}
