import { strings } from '../../lib/shared/strings';
import { ConfirmPopup } from '../../lib/page/confirmPopup';
import { confirmation, type Confirming } from './confirming';

export function ShellConfirm({
  confirming,
  onConfirm,
  onDontSave,
  onCancel,
}: {
  readonly confirming: Confirming;
  readonly onConfirm: () => void;
  readonly onDontSave: () => void;
  readonly onCancel: () => void;
}) {
  const { dontSave, ...asked } = confirmation(confirming);
  return (
    <ConfirmPopup
      {...asked}
      onConfirm={onConfirm}
      onCancel={onCancel}
      {...(dontSave === true && {
        extra: { label: strings.confirm.dontSave, onClick: onDontSave },
      })}
    />
  );
}
