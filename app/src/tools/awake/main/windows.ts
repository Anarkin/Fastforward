import koffi from 'koffi';
import {
  defineStructOnce,
  type StructRegistry,
} from '../../../lib/main/koffiDefinitions';
import { called, type Native } from '../../../lib/main/nativeCalls';

const inputMouse = 0;
const mouseEventMove = 0x0001;

const mouseInputType = 'AwakeMouseInput';
const inputType = 'AwakeInput';

interface ZeroMoveInput {
  readonly type: number;
  readonly mi: {
    readonly dx: number;
    readonly dy: number;
    readonly mouseData: number;
    readonly dwFlags: number;
    readonly time: number;
    readonly dwExtraInfo: number;
  };
}

const zeroMove: ZeroMoveInput = {
  type: inputMouse,
  mi: {
    dx: 0,
    dy: 0,
    mouseData: 0,
    dwFlags: mouseEventMove,
    time: 0,
    dwExtraInfo: 0,
  },
};

export interface WindowsAwakeKoffi extends StructRegistry {
  readonly load: (name: string) => {
    readonly func: (signature: string) => Pick<Native, 'async'>;
  };
  readonly sizeof: (type: string) => number;
}

interface WindowsBindings {
  readonly sendInput: Pick<Native, 'async'>;
  readonly inputBytes: number;
}

const bindings = new WeakMap<WindowsAwakeKoffi, WindowsBindings>();

function bindingsFor(native: WindowsAwakeKoffi): WindowsBindings {
  let loaded = bindings.get(native);
  if (loaded === undefined) {
    defineStructOnce(native, mouseInputType, {
      dx: 'int32_t',
      dy: 'int32_t',
      mouseData: 'uint32_t',
      dwFlags: 'uint32_t',
      time: 'uint32_t',
      dwExtraInfo: 'uintptr_t',
    });
    defineStructOnce(native, inputType, {
      type: 'uint32_t',
      mi: mouseInputType,
    });
    const user32 = native.load('user32.dll');
    loaded = {
      sendInput: user32.func(
        `uint32_t SendInput(uint32_t count, ${inputType} *inputs, int32_t size)`,
      ),
      inputBytes: native.sizeof(inputType),
    };
    bindings.set(native, loaded);
  }
  return loaded;
}

export function windowsNudge(
  native: WindowsAwakeKoffi = koffi,
): () => Promise<boolean> {
  return async () => {
    const { sendInput, inputBytes } = bindingsFor(native);
    const sent = await called(sendInput, 1, zeroMove, inputBytes);
    return Number(sent) === 1;
  };
}
