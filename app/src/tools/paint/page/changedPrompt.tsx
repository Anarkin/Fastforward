import { ConfirmPopup } from '../../../lib/page/confirmPopup';
import { strings } from '../../../lib/shared/strings';
import { usePaint, usePaintActions } from './store';

export function ChangedPrompt({
  onSaveOver,
}: {
  readonly onSaveOver: () => void;
}) {
  const tab = usePaint((state) => state.tab);
  const file = usePaint((state) => state.file) ?? '';
  const asking = usePaint(
    (state) =>
      state.tab !== undefined &&
      state.tabs.get(state.tab)?.askingChanged === true,
  );
  const { answerChanged, readAgain } = usePaintActions();
  if (tab === undefined || !asking) {
    return null;
  }
  return (
    <ConfirmPopup
      title={strings.editor.changedTitle}
      lines={strings.editor.overwriteLines(file)}
      confirm={strings.editor.saveOver}
      extra={{
        label: strings.editor.readAgain,
        onClick: () => {
          answerChanged(tab);
          readAgain(tab);
        },
      }}
      onConfirm={() => {
        answerChanged(tab);
        onSaveOver();
      }}
      onCancel={() => answerChanged(tab)}
    />
  );
}
