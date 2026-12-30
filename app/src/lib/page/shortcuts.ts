import { takesText } from './textContext';
import { useEffect, useEffectEvent } from 'react';
import {
  pressed,
  pressedAlone,
  type Binding,
  type KeyPress,
} from '../shared/keymap';

export type KeyEvent = KeyPress & { readonly target: EventTarget | null };

export function keyPressed<Value>(
  binding: Binding<Value>,
  event: KeyEvent,
): Value | undefined {
  return pressed(binding, event, typing(event.target));
}

export function isKeyPress(event: Event): event is Event & KeyEvent {
  return 'key' in event;
}

const fields = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

function isElement(target: EventTarget | null): target is HTMLElement {
  return target !== null && 'tagName' in target;
}

function isField(target: EventTarget | null): boolean {
  return isElement(target) && fields.has(target.tagName);
}

function typing(target: EventTarget | null): boolean {
  return (
    isField(target) ||
    (isElement(target) && (target.isContentEditable || takesText(target)))
  );
}

interface KeyDownRegistry {
  readonly normal: Set<(event: KeyboardEvent) => void>;
  readonly fallback: Set<(event: KeyboardEvent) => void>;
  readonly dispatch: (event: KeyboardEvent) => void;
}

const keyDownRegistries = new WeakMap<Window, KeyDownRegistry>();

function registerWindowKeyDown(
  target: Window,
  handler: (event: KeyboardEvent) => void,
  fallback: boolean,
): () => void {
  let registry = keyDownRegistries.get(target);
  if (registry === undefined) {
    const normal = new Set<(event: KeyboardEvent) => void>();
    const fallbacks = new Set<(event: KeyboardEvent) => void>();
    const dispatch = (event: KeyboardEvent) => {
      for (const each of Array.from(normal)) {
        each(event);
      }
      for (const each of Array.from(fallbacks)) {
        each(event);
      }
    };
    registry = { normal, fallback: fallbacks, dispatch };
    keyDownRegistries.set(target, registry);
    target.addEventListener('keydown', dispatch);
  }
  const bucket = fallback ? registry.fallback : registry.normal;
  bucket.add(handler);
  return () => {
    bucket.delete(handler);
    if (registry.normal.size === 0 && registry.fallback.size === 0) {
      target.removeEventListener('keydown', registry.dispatch);
      keyDownRegistries.delete(target);
    }
  };
}

function useWindowKeyDown(
  handler: (event: KeyboardEvent) => void,
  fallback = false,
): void {
  const onKeyDown = useEffectEvent(handler);
  useEffect(
    () => registerWindowKeyDown(window, onKeyDown, fallback),
    [fallback],
  );
}

export function modalOpen(): boolean {
  return (
    typeof document !== 'undefined' &&
    document.querySelector("[aria-modal='true']") !== null
  );
}

export function appKeyPressed<Value>(
  binding: Binding<Value>,
  event: KeyEvent,
): Value | undefined {
  if (!binding.dialogs && modalOpen()) {
    return undefined;
  }
  return isElement(event.target) &&
    ((!binding.dialogs &&
      event.target.closest("[aria-modal='true']") !== null) ||
      (pressedAlone(event) && event.target.closest('.menu') !== null))
    ? undefined
    : keyPressed(binding, event);
}

export function useBinding<Value>(
  binding: Binding<Value>,
  action: (value: Value) => void,
  enabled = true,
  {
    fallback = false,
    leavesFields = false,
    accept = () => true,
  }: {
    readonly fallback?: boolean;
    readonly leavesFields?: boolean;
    readonly accept?: (value: Value) => boolean;
  } = {},
): void {
  useWindowKeyDown((event) => {
    const value =
      enabled && !(leavesFields && isField(event.target))
        ? appKeyPressed(binding, event)
        : undefined;
    if (value !== undefined && accept(value)) {
      event.preventDefault();
      action(value);
    }
  }, fallback);
}
