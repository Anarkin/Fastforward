import {
  ChangeSet,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type TransactionSpec,
} from '@codemirror/state';
import {
  noSavingRules,
  savingFixChanges,
  type SavingRules,
} from '../shared/savingRules';

export const savingRulesField = StateField.define<SavingRules>({
  create: () => noSavingRules,
  update: (rules) => rules,
});

export const savingRulesOf = (shown: {
  readonly trimTrailingWhitespace?: boolean;
  readonly insertFinalNewline?: boolean;
}): Extension =>
  savingRulesField.init(() => ({
    trimTrailingWhitespace: shown.trimTrailingWhitespace === true,
    insertFinalNewline: shown.insertFinalNewline === true,
  }));

const saved = StateEffect.define();

export const markedSaved = (): TransactionSpec => ({ effects: saved.of(null) });

export const sinceSavedField = StateField.define<ChangeSet>({
  create: (state) => ChangeSet.empty(state.doc.length),
  update: (since, transaction) =>
    transaction.effects.some((effect) => effect.is(saved))
      ? ChangeSet.empty(transaction.newDoc.length)
      : transaction.docChanged
        ? since.compose(transaction.changes)
        : since,
  toJSON: (since): unknown => {
    const json: unknown = since.toJSON();
    return json;
  },
  fromJSON: (json, state) => {
    try {
      const restored = ChangeSet.fromJSON(json);
      return restored.newLength === state.doc.length
        ? restored
        : ChangeSet.empty(state.doc.length);
    } catch {
      return ChangeSet.empty(state.doc.length);
    }
  },
});

export function savingFixes(state: EditorState): TransactionSpec | undefined {
  const since = state.field(sinceSavedField, false);
  if (since === undefined) {
    return undefined;
  }
  const rules = state.field(savingRulesField, false) ?? noSavingRules;
  const changes = savingFixChanges(state.doc, since, rules);
  return changes.length === 0 ? undefined : { changes };
}
