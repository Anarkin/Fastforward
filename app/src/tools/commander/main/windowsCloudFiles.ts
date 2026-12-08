import koffi from 'koffi';
import { cloudFilesIn, type CloudFileChecker } from './windowsCloudFilesIn';

let active: CloudFileChecker | undefined;

export function streamsFromGoogleDrive(file: string): boolean {
  active ??= cloudFilesIn(koffi);
  return active.check(file);
}

export function closeGoogleDriveStreams(): void {
  const current = active;
  active = undefined;
  current?.close();
}
