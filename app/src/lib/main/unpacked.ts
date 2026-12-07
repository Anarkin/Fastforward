import { createRequire } from 'node:module';

export function unpacked(file: string): string {
  return file.replace(
    /([\\/])app\.asar([\\/])/,
    (_match, before: string, after: string) =>
      `${before}app.asar.unpacked${after}`,
  );
}

export function unpackedKoffi(from = __filename): string {
  return unpacked(createRequire(unpacked(from)).resolve('koffi'));
}
