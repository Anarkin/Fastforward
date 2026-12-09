import type { TypeObject } from 'koffi';

export type Koffi = typeof import('koffi').default;

export interface StructRegistry {
  readonly type: (name: string) => unknown;
  readonly struct: (name: string, fields: Record<string, string>) => unknown;
}

export function defineStructOnce(
  native: StructRegistry,
  name: string,
  fields: Record<string, string>,
): void {
  try {
    native.type(name);
  } catch {
    native.struct(name, fields);
  }
}

export function definitionsIn(koffi: Koffi): {
  readonly protoOnce: (definition: string) => TypeObject;
  readonly structOnce: (
    name: string,
    fields: Record<string, string | TypeObject>,
  ) => TypeObject;
} {
  const reused = (
    name: string | undefined,
    define: () => TypeObject,
  ): TypeObject => {
    if (name !== undefined) {
      try {
        return koffi.type(name);
      } catch {
        return define();
      }
    }
    return define();
  };
  return {
    protoOnce: (definition) =>
      reused(/(\w+)\s*\(/.exec(definition)?.[1], () => koffi.proto(definition)),
    structOnce: (name, fields) =>
      reused(name, () => koffi.struct(name, fields)),
  };
}
