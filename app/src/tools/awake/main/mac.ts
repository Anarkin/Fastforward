import koffi from 'koffi';
import {
  defineStructOnce,
  type StructRegistry,
} from '../../../lib/main/koffiDefinitions';
import { called, type Native } from '../../../lib/main/nativeCalls';
import { propertyOf } from '../../../lib/shared/objects';

const coreGraphicsFramework =
  '/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics';
const coreFoundationFramework =
  '/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation';

const pointType = 'AwakePoint';
const eventMouseMoved = 5;
const hidEventTap = 0;
const mouseButtonLeft = 0;

export interface MacAwakeKoffi extends StructRegistry {
  readonly load: (name: string) => {
    readonly func: (signature: string) => Pick<Native, 'async'>;
  };
}

interface MacBindings {
  readonly createEvent: Pick<Native, 'async'>;
  readonly eventLocation: Pick<Native, 'async'>;
  readonly createMouseEvent: Pick<Native, 'async'>;
  readonly postEvent: Pick<Native, 'async'>;
  readonly release: Pick<Native, 'async'>;
}

const bindings = new WeakMap<MacAwakeKoffi, MacBindings>();

function bindingsFor(native: MacAwakeKoffi): MacBindings {
  let loaded = bindings.get(native);
  if (loaded === undefined) {
    defineStructOnce(native, pointType, { x: 'double', y: 'double' });
    const coreGraphics = native.load(coreGraphicsFramework);
    const coreFoundation = native.load(coreFoundationFramework);
    loaded = {
      createEvent: coreGraphics.func('void *CGEventCreate(void *source)'),
      eventLocation: coreGraphics.func(
        `${pointType} CGEventGetLocation(void *event)`,
      ),
      createMouseEvent: coreGraphics.func(
        `void *CGEventCreateMouseEvent(void *source, uint32_t mouseType, ${pointType} mouseCursorPosition, uint32_t mouseButton)`,
      ),
      postEvent: coreGraphics.func(
        'void CGEventPost(uint32_t tap, void *event)',
      ),
      release: coreFoundation.func('void CFRelease(void *cf)'),
    };
    bindings.set(native, loaded);
  }
  return loaded;
}

function pointOf(
  value: unknown,
): { readonly x: number; readonly y: number } | undefined {
  const x = propertyOf(value, 'x');
  const y = propertyOf(value, 'y');
  return typeof x === 'number' &&
    typeof y === 'number' &&
    Number.isFinite(x) &&
    Number.isFinite(y)
    ? { x, y }
    : undefined;
}

export function macNudge(
  native: MacAwakeKoffi = koffi,
): () => Promise<boolean> {
  return async () => {
    const { createEvent, eventLocation, createMouseEvent, postEvent, release } =
      bindingsFor(native);
    const probe = await called(createEvent, null);
    if (probe === null || probe === undefined) {
      return false;
    }
    let location: unknown;
    try {
      location = await called(eventLocation, probe);
    } finally {
      await called(release, probe);
    }
    const point = pointOf(location);
    if (point === undefined) {
      return false;
    }
    const move = await called(
      createMouseEvent,
      null,
      eventMouseMoved,
      point,
      mouseButtonLeft,
    );
    if (move === null || move === undefined) {
      return false;
    }
    try {
      await called(postEvent, hidEventTap, move);
    } finally {
      await called(release, move);
    }
    return true;
  };
}
