import { joinedPath } from '../../../lib/page/pathLooks';
import { ConfirmPopup } from '../../../lib/page/confirmPopup';
import { PromptPopup } from '../../../lib/page/promptPopup';
import { otherSide } from '../shared/sides';
import {
  baseNameOf,
  copyName,
  newFileProblem,
  newFolderProblem,
  paneEntryOf,
  paneSiblingsOf,
  renamedPart,
  renameProblem,
} from './naming';
import { passwordQuestion } from './passwordAsking';
import { deleteQuestion } from './deleting';
import { emptyBinQuestion } from './binQuestion';
import { transferQuestion } from './transferring';
import { TransferPopup } from './transferPopup';
import { PackPopup } from './packPopup';
import { MarkPopup } from './markPopup';
import { SearchPopup } from './searchPopup';
import { ChangeFilesView } from './changeFilesView';
import { strings } from '../../../lib/shared/strings';
import { useCommander, useCommanderActions } from './store';
import { noAccessShown } from './received';

export function GlobalCommanderPopups() {
  const askingPassword = useCommander((state) => state.askingPassword);
  const askingUpdate = useCommander((state) => state.askingUpdate);
  const { answerPassword, answerUpdate, keepPasswordTyped } =
    useCommanderActions();
  return (
    <>
      <TransferPopup />
      {askingUpdate !== undefined && (
        <ConfirmPopup
          key={`update:${askingUpdate.ask}`}
          title={strings.commander.updateTitle}
          lines={strings.commander.updateLines(
            askingUpdate.name,
            askingUpdate.archive,
          )}
          confirm={strings.commander.updateConfirm}
          cancel={strings.commander.updateLater}
          onConfirm={() => answerUpdate(true)}
          onCancel={() => answerUpdate(false)}
        />
      )}
      {askingPassword !== undefined && (
        <PromptPopup
          key={`password:${askingPassword.ask}`}
          {...passwordQuestion(askingPassword)}
          label={strings.commander.passwordLabel}
          confirm={strings.commander.passwordOpen}
          problemOf={(password) =>
            password === '' ? strings.commander.noPassword : undefined
          }
          secret
          typed={askingPassword.typed}
          onTyped={keepPasswordTyped}
          onConfirm={answerPassword}
          onCancel={() => answerPassword(undefined)}
        />
      )}
    </>
  );
}

export function CommanderPopups() {
  const tab = useCommander((state) => state.view.tab);
  const canElevate = useCommander((state) => state.view.canElevate);
  const deleting = useCommander((state) => state.deleting);
  const askingEmptyBin = useCommander((state) => state.askingEmptyBin);
  const transferring = useCommander((state) => state.transferring);
  const makingFolder = useCommander((state) => state.makingFolder);
  const makingFile = useCommander((state) => state.makingFile);
  const listedForFile = useCommander((state) =>
    state.makingFile === undefined
      ? undefined
      : state.view.panes[state.makingFile.side]?.entries,
  );
  const platform = useCommander((state) => state.view.platform);
  const listed = useCommander((state) =>
    state.makingFolder === undefined
      ? undefined
      : state.view.panes[state.makingFolder.side]?.entries,
  );
  const noAccess = useCommander(noAccessShown);
  const renaming = useCommander((state) => state.renaming);
  const renamedPane = useCommander((state) =>
    state.renaming === undefined
      ? undefined
      : state.view.panes[state.renaming.side],
  );
  const copyingAs = useCommander((state) => state.copyingAs);
  const copiedIntoPane = useCommander((state) =>
    state.copyingAs === undefined
      ? undefined
      : state.view.panes[otherSide(state.copyingAs.side)],
  );
  const copiedFolder = useCommander(({ copyingAs: asked, view }) =>
    asked === undefined
      ? false
      : paneEntryOf(view.panes[asked.side], asked.name)?.folder === true,
  );
  const goingTo = useCommander((state) => state.goingTo);
  const {
    confirmDelete,
    cancelDelete,
    answerEmptyBin,
    confirmTransfer,
    cancelTransfer,
    makeFolder,
    cancelNewFolder,
    makeFile,
    cancelNewFile,
    closeNoAccess,
    elevate,
    rename,
    cancelRename,
    copyAs,
    cancelCopyAs,
    goTo,
    cancelGoTo,
    keepTyped,
  } = useCommanderActions();
  const renamedIn =
    renaming === undefined
      ? undefined
      : paneSiblingsOf(renamedPane, renaming.name, platform);
  const renamedFolder =
    renaming !== undefined &&
    paneEntryOf(renamedPane, renaming.name)?.folder === true;
  const copiedInto =
    copyingAs === undefined
      ? undefined
      : paneSiblingsOf(copiedIntoPane, undefined, platform);
  const renamed =
    renaming === undefined ? undefined : baseNameOf(renaming.name, platform);
  const suggested =
    copyingAs === undefined
      ? undefined
      : copyName(
          baseNameOf(copyingAs.name, platform),
          copiedFolder,
          copiedInto,
          platform,
        );
  return (
    <>
      <GlobalCommanderPopups />
      <PackPopup />
      <MarkPopup />
      <SearchPopup />
      <ChangeFilesView />
      {makingFolder !== undefined && (
        <PromptPopup
          key={`makingFolder:${makingFolder.tab}`}
          title={strings.commander.newFolderTitle}
          lines={strings.commander.newFolderLines(makingFolder.folder)}
          label={strings.commander.newFolderName}
          confirm={strings.commander.makeFolder}
          problemOf={(name) => newFolderProblem(name, listed, platform)}
          typed={makingFolder.typed}
          onTyped={(typed) => keepTyped('makingFolder', typed)}
          onConfirm={makeFolder}
          onCancel={cancelNewFolder}
        />
      )}
      {makingFile !== undefined && (
        <PromptPopup
          key={`makingFile:${makingFile.tab}`}
          title={strings.commander.newFileTitle}
          lines={strings.commander.newFolderLines(makingFile.folder)}
          label={strings.commander.newFolderName}
          confirm={strings.commander.editNewFile}
          problemOf={(name) => newFileProblem(name, listedForFile, platform)}
          typed={makingFile.typed}
          onTyped={(typed) => keepTyped('makingFile', typed)}
          onConfirm={makeFile}
          onCancel={cancelNewFile}
        />
      )}
      {renaming !== undefined && renamed !== undefined && (
        <PromptPopup
          key={`renaming:${renaming.tab}`}
          title={strings.commander.renameTitle}
          lines={strings.commander.itemLines(
            joinedPath(renaming.folder, renaming.name),
          )}
          label={strings.commander.newName}
          confirm={strings.commander.renameConfirm}
          initial={renamed}
          selectedUpTo={renamedPart(renamed, renamedFolder)}
          problemOf={(to) => renameProblem(to, renamed, renamedIn, platform)}
          typed={renaming.typed}
          onTyped={(typed) => keepTyped('renaming', typed)}
          onConfirm={rename}
          onCancel={cancelRename}
        />
      )}
      {copyingAs !== undefined && suggested !== undefined && (
        <PromptPopup
          key={`copyingAs:${copyingAs.tab}`}
          title={strings.commander.copyAsTitle}
          lines={
            transferQuestion(
              [copyingAs.name],
              copyingAs.folder,
              false,
              copyingAs.target,
            ).lines
          }
          label={strings.commander.newName}
          fieldLabel={strings.commander.copyAsField}
          confirm={strings.commander.copyTitle}
          initial={suggested}
          selectedUpTo={renamedPart(suggested, copiedFolder)}
          problemOf={(to) => newFolderProblem(to, copiedInto, platform)}
          typed={copyingAs.typed}
          onTyped={(typed) => keepTyped('copyingAs', typed)}
          onConfirm={copyAs}
          onCancel={cancelCopyAs}
        />
      )}
      {goingTo !== undefined && (
        <PromptPopup
          key={`goingTo:${goingTo.tab}`}
          title={strings.commander.goToTitle}
          label={strings.commander.goToField}
          confirm={strings.commander.goToConfirm}
          initial={goingTo.folder}
          selectedUpTo={goingTo.folder.length}
          problemOf={(to) => (to === '' ? strings.commander.noPath : undefined)}
          typed={goingTo.typed}
          onTyped={(typed) => keepTyped('goingTo', typed)}
          onConfirm={goTo}
          onCancel={cancelGoTo}
        />
      )}
      {transferring !== undefined && (
        <ConfirmPopup
          key={`transferring:${transferring.tab}`}
          {...transferQuestion(
            transferring.names,
            transferring.folder,
            transferring.move,
            transferring.target,
            transferring.existing?.length,
          )}
          onConfirm={() => confirmTransfer()}
          onCancel={cancelTransfer}
          {...(transferring.existing !== undefined &&
            transferring.existing.length < transferring.names.length && {
              extra: {
                label: strings.commander.skipThem,
                onClick: () => confirmTransfer('skip'),
              },
            })}
        />
      )}
      {deleting !== undefined && (
        <ConfirmPopup
          key={`deleting:${deleting.tab}`}
          {...deleteQuestion(
            deleting.names,
            deleting.permanently,
            document.documentElement.dataset.platform,
            deleting.binOff,
            deleting.archive,
            deleting.folder,
          )}
          onConfirm={confirmDelete}
          onCancel={cancelDelete}
        />
      )}
      {askingEmptyBin !== undefined && (
        <ConfirmPopup
          key={`emptyBin:${askingEmptyBin.ask}`}
          {...emptyBinQuestion(
            askingEmptyBin.summary,
            platform ?? document.documentElement.dataset.platform,
          )}
          onConfirm={() => answerEmptyBin(true)}
          onCancel={() => answerEmptyBin(false)}
        />
      )}
      {noAccess !== undefined && (
        <ConfirmPopup
          key={`noAccess:${noAccess.tab}`}
          title={strings.commander.noAccessTitle}
          lines={strings.commander.folderLines(noAccess.folder)}
          confirm={strings.confirm.ok}
          cancel={null}
          onConfirm={closeNoAccess}
          onCancel={closeNoAccess}
          extra={
            canElevate && noAccess.asAdministrator && tab !== undefined
              ? {
                  label: strings.commander.asAdministrator,
                  onClick: elevate,
                }
              : undefined
          }
        />
      )}
    </>
  );
}
