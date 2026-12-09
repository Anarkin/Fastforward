import { ConfirmPopup } from '../../../lib/page/confirmPopup';
import { strings } from '../../../lib/shared/strings';
import { askingChangedShown } from './state';
import { useCanvas, useCanvasActions } from './store';

export function ChangedPrompt() {
  const tab = useCanvas((state) => state.tab);
  const file = useCanvas((state) => state.file) ?? '';
  const asking = useCanvas(askingChangedShown);
  const { answerChanged, save, reload } = useCanvasActions();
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
          reload(tab);
        },
      }}
      onConfirm={() => {
        answerChanged(tab);
        save(tab, { overwriteChanged: true });
      }}
      onCancel={() => {
        answerChanged(tab);
      }}
    />
  );
}
