import type koffi from 'koffi';
import { createRequire } from 'node:module';
import { ownPropertyOf } from '../shared/objects';

export type KoffiModule = typeof koffi;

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

function isKoffi(value: unknown): value is KoffiModule {
  return typeof ownPropertyOf(value, 'load') === 'function';
}

export function loadKoffi(file: string): KoffiModule {
  const requireModule: (name: string) => unknown = createRequire(file);
  const loaded = requireModule(file);
  if (!isKoffi(loaded)) {
    throw new Error(`Could not load koffi from ${file}`);
  }
  return loaded;
}
