type Listener = () => void;

export const bufferUsage = { copyDst: 8, uniform: 64, storage: 128 } as const;

export const textureUsage = {
  copyDst: 2,
  textureBinding: 4,
  renderAttachment: 16,
} as const;

export const shaderStage = { vertex: 1, fragment: 2 } as const;

export function isGpuContext(context: unknown): context is GPUCanvasContext {
  return (
    typeof context === 'object' && context !== null && 'configure' in context
  );
}

interface Lost {
  readonly lost: Promise<unknown>;
  readonly addEventListener?: (
    type: string,
    listener: (event: unknown) => void,
  ) => void;
}

const defaultRecoveryDelays: readonly number[] = [100, 300, 1000, 3000];

function reportUncaptured(event: unknown): void {
  const error: unknown =
    typeof event === 'object' && event !== null
      ? Reflect.get(event, 'error')
      : undefined;
  const message: unknown =
    typeof error === 'object' && error !== null
      ? Reflect.get(error, 'message')
      : undefined;
  const text =
    typeof message === 'string' && message !== ''
      ? message
      : typeof error === 'string' && error !== ''
        ? error
        : 'WebGPU uncaptured error';
  const reported = new Error(text);
  if (typeof reportError === 'function') {
    reportError(reported);
  }
}

interface Asked<Device> {
  requestAdapter(): Promise<{
    requestDevice(): Promise<Device | undefined>;
  } | null>;
}

interface Gpu<Device> {
  readonly device: () => Device | undefined;
  readonly generation: () => number;
  readonly refused: () => boolean;
  readonly watch: (listener: Listener) => () => void;
}

export function gpuOf<Device extends Lost>(
  page: {
    readonly gpu?: Asked<Device> | undefined;
  },
  recoveryDelays: readonly number[] = defaultRecoveryDelays,
): Gpu<Device> {
  const listeners = new Set<Listener>();
  const keptForGood: Device[] = [];
  let device: Device | undefined;
  let generation = 0;
  let asked = false;
  let refused = false;
  let hadDevice = false;
  let recoveryAttempt = 0;
  const told = () => {
    generation++;
    for (const listener of listeners) {
      listener();
    }
  };
  const refuse = () => {
    refused = true;
    told();
  };
  const ask = (gpu: Asked<Device>) => {
    asked = true;
    const failed = () => {
      if (hadDevice && recoveryAttempt < recoveryDelays.length) {
        const delay = recoveryDelays[recoveryAttempt] ?? 0;
        recoveryAttempt++;
        setTimeout(() => ask(gpu), delay);
        return;
      }
      refuse();
    };
    void gpu
      .requestAdapter()
      .then((adapter) => adapter?.requestDevice())
      .then((made) => {
        if (made === undefined) {
          failed();
          return;
        }
        device = made;
        hadDevice = true;
        recoveryAttempt = 0;
        keptForGood.push(made);
        made.addEventListener?.('uncapturederror', reportUncaptured);
        told();
        void made.lost.then(() => {
          if (device === made) {
            device = undefined;
            told();
            ask(gpu);
          }
        });
      }, failed);
  };
  return {
    device: () => {
      if (!asked && page.gpu !== undefined) {
        ask(page.gpu);
      }
      return device;
    },
    generation: () => generation,
    refused: () => refused || page.gpu === undefined,
    watch: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

const gpu = gpuOf<GPUDevice>(navigator);

export const gpuDevice = gpu.device;

export const gpuGeneration = gpu.generation;

export const gpuRefused = gpu.refused;

export const watchGpu = gpu.watch;
