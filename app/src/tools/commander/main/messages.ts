import type { Page } from '../../../shell/main/toolContract';
import type { CommanderToHost } from '../shared/protocol';
import { maxDroppedIcons } from '../shared/icons';
import type { Sides } from './sides';
import type { FileCommands } from './fileCommands';
import type { Navigation } from './navigation';
import type { SystemCommands } from './systemCommands';
import type { ItemChanges } from './itemChanges';
import type { TransferCommands } from './transferCommands';
import type { PackCommands } from './packCommands';
import type { Transfers } from './transfers';
import type { Listings } from './listings';
import type { SideFlat } from './sideFlat';
import type { SideSearch } from './sideSearch';
import type { SideSizes } from './sideSizes';
import type { ArchiveListing } from './archiveListing';
import type { ArchivePasswords } from './archivePasswords';
import type { ArchiveCopies } from './archiveCopies';
import type { Elevation } from './elevation';
import type { SettingsCommands } from './settingsCommands';
import type { ChangeCommands } from './changeCommands';
import type { BinCommands } from './binCommands';
import type { ThumbnailServing } from './thumbnailServing';
import type { Icons } from './icons';
import type { SideDuplicates } from './sideDuplicates';

export interface CommanderMessageDeps {
  readonly sides: Sides;
  readonly fileCommands: FileCommands;
  readonly navigation: Navigation;
  readonly systemCommands: SystemCommands;
  readonly itemChanges: ItemChanges;
  readonly transferCommands: TransferCommands;
  readonly packCommands: PackCommands;
  readonly transfers: Transfers;
  readonly listings: Listings;
  readonly flat: SideFlat;
  readonly search: SideSearch;
  readonly sizes: SideSizes;
  readonly archiveListing: ArchiveListing;
  readonly passwords: ArchivePasswords;
  readonly copies: ArchiveCopies;
  readonly elevation: Elevation;
  readonly settings: SettingsCommands;
  readonly changeCommands: ChangeCommands;
  readonly binCommands: BinCommands;
  readonly thumbnailServing: ThumbnailServing;
  readonly icons: Icons;
  readonly duplicates: SideDuplicates;
  readonly postDrives: (page: Page) => Promise<void>;
}

export class CommanderMessages {
  constructor(private readonly deps: CommanderMessageDeps) {}

  async receive(page: Page, message: CommanderToHost): Promise<void> {
    const {
      sides,
      fileCommands,
      navigation,
      systemCommands,
      itemChanges,
      transferCommands,
      packCommands,
      transfers,
      listings,
      flat,
      search,
      sizes,
      archiveListing,
      passwords,
      copies,
      elevation,
      settings,
      changeCommands,
      binCommands,
      thumbnailServing,
      icons,
      duplicates,
      postDrives,
    } = this.deps;
    switch (message.type) {
      case 'editFile':
        return fileCommands.editFile(
          page,
          sides.namingPane(page, message.tab, message.side, message.folder),
          message.name,
        );
      case 'open':
        return fileCommands.openEntry(
          page,
          sides.namingPane(page, message.tab, message.side, message.folder),
          message.name,
        );
      case 'drive':
        return navigation.drive(page, message.tab, message.side, message.drive);
      case 'listDrives':
        return postDrives(page);
      case 'step':
        return navigation.step(page, message.tab, message.side, message.step);
      case 'view':
        return fileCommands.view(
          page,
          sides.namingPane(page, message.tab, message.side, message.folder),
          message.name,
        );
      case 'drawCanvas':
        return fileCommands.drawCanvas(
          page,
          sides.namingPane(page, message.tab, message.side, message.folder),
          message.name,
        );
      case 'openHttp':
        return fileCommands.openHttp(
          page,
          sides.namingPane(page, message.tab, message.side, message.folder),
          message.name,
        );
      case 'openPaint':
        return fileCommands.openPaint(
          page,
          sides.namingPane(page, message.tab, message.side, message.folder),
          message.name,
        );
      case 'shellMenu':
        return systemCommands.shellMenu(page, message);
      case 'delete':
        return itemChanges.delete(page, message);
      case 'askEmptyBin':
        return binCommands.askEmpty(page, message.tab);
      case 'emptyBin':
        return binCommands.answerEmpty(page, message.ask, message.confirm);
      case 'transfer':
        return transferCommands.transfer(page, message);
      case 'newFolder':
        return itemChanges.newFolder(page, message);
      case 'newFile':
        return fileCommands.newFile(page, message);
      case 'rename':
        return itemChanges.rename(page, message);
      case 'copyAs':
        return transferCommands.copyAs(page, message);
      case 'pack':
        return packCommands.pack(page, message);
      case 'testArchives':
        packCommands.testArchives(page, message);
        return undefined;
      case 'copyToClipboard':
        return systemCommands.copyToClipboard(page, message);
      case 'drag':
        return systemCommands.drag(page, message);
      case 'paste':
        return transferCommands.paste(page, message);
      case 'answerClash':
        transfers.answer(
          message.transfer,
          message.asked,
          message.answer,
          message.all,
        );
        return undefined;
      case 'stopTransfer':
        transfers.stop(message.transfer);
        return undefined;
      case 'hideTransfer':
        transfers.hide(message.transfer);
        return undefined;
      case 'compare':
        return fileCommands.compare(page, message.tab, message.files);
      case 'reread':
        return listings.reread(page, message);
      case 'flat':
        return flat.turnFlat(page, message);
      case 'search':
        return search.search(page, message);
      case 'stopReading':
        listings.stopReading(page, message);
        return undefined;
      case 'countSizes':
        sizes.countSizes(page, message);
        return undefined;
      case 'openOnSide':
        return archiveListing.openOnSide(page, message);
      case 'enterArchive':
        return archiveListing.enterArchive(page, message);
      case 'password':
        passwords.answerPassword(page, message.ask, message.password);
        return undefined;
      case 'updateArchive':
        copies.answerUpdate(page, message.ask, message.update);
        return undefined;
      case 'openRepository':
        return fileCommands.openRepository(page, message);
      case 'folderCommand':
        return fileCommands.folderCommand(page, message);
      case 'elevate':
        return elevation.elevate(page, message.tab, message.side);
      case 'activate': {
        const shown = sides.shownPane(page, message.tab, message.side);
        const panes = shown && sides.panes.get(shown.tab);
        if (shown !== undefined && panes !== undefined) {
          panes.active = shown.side;
        }
        return undefined;
      }
      case 'columns':
        return settings.columns(page, message);
      case 'sort':
        return settings.sort(page, message);
      case 'saveThumbnail':
        return thumbnailServing.saveThumbnail(message);
      case 'dropIcons':
        if (
          Array.isArray(message.tickets) &&
          message.tickets.length <= maxDroppedIcons &&
          message.tickets.every((ticket) => typeof ticket === 'string')
        ) {
          icons.drop(message.tickets);
        }
        return undefined;
      case 'showHidden':
        return settings.showHidden(page, message);
      case 'addBookmark':
        return settings.addBookmark(page, message);
      case 'removeBookmark':
        return settings.removeBookmark(page, message);
      case 'goToBookmark':
        return navigation.goToBookmark(page, message);
      case 'goTo':
        return navigation.goTo(page, message);
      case 'duplicates':
        duplicates.turnDuplicates(page, message);
        return undefined;
      case 'openChangeFiles':
        return changeCommands.open(page, message);
      case 'closeChangeFiles':
        changeCommands.close(page, message.tab);
        return undefined;
      case 'applyChangeRename':
        return changeCommands.applyRename(page, message);
      case 'undoChangeRename':
        return changeCommands.undoRename(page, message.tab);
      case 'applyChangeDates':
        return changeCommands.applyDates(page, message);
      case 'applyChangeAttributes':
        return changeCommands.applyAttributes(page, message);
      case 'applyChangeImages':
        return changeCommands.applyImages(page, message);
      case 'changeImageRendered':
        changeCommands.handleImageRendered(page, message);
        return undefined;
      case 'stopChangeFiles':
        changeCommands.stop(page, message.tab);
        return undefined;
      case 'saveRenamePreset':
        return settings.saveRenamePreset(page, message.preset);
      case 'removeRenamePreset':
        return settings.removeRenamePreset(page, message.name);
      case 'saveImagePreset':
        return settings.saveImagePreset(page, message.preset);
      case 'removeImagePreset':
        return settings.removeImagePreset(page, message.name);
      default:
        return message satisfies never;
    }
  }
}
