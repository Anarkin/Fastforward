import {
  toolSettingBounds,
  toolSettingChoices,
  toolSettingIntegers,
  toolSettingListKinds,
  toolSettingMinimums,
  toolSettingParsers,
  toolSettingStandIns,
  type SettingPath,
} from '../shared/tools';
import { strings } from '../../lib/shared/strings';
import type { Sentence } from '../../lib/shared/sentences';
import {
  cursorStyles,
  cursorWidthBounds,
} from '../../lib/shared/cursorSettings';
import { isObject, type JsonObject } from '../../lib/main/json';
import { isFullFolder } from '../../lib/main/saveFolder';
import { cssProblem } from './cssKinds';
import {
  lineHeightBounds,
  noticeSecondsBounds,
  recentFoldersBounds,
  tabSizeBounds,
  themes,
  tipDelayBounds,
  wheelRowsBounds,
  type Settings,
} from './settings';

type JsonKind = 'boolean' | 'number' | 'string' | 'object';

function jsonKind(value: unknown): JsonKind {
  const kind = typeof value;
  switch (kind) {
    case 'boolean':
    case 'number':
    case 'string':
      return kind;
    default:
      return 'object';
  }
}

function itemKind(
  name: string,
  fallback: readonly unknown[],
): JsonKind | undefined {
  return fallback.length > 0
    ? jsonKind(fallback[0])
    : toolSettingListKinds.get(name);
}

function wrongKind(name: string, fallback: unknown): Sentence {
  if (Array.isArray(fallback)) {
    const kind = itemKind(name, fallback);
    return kind === undefined
      ? strings.settings.shouldBe.list(name)
      : strings.settings.shouldBeListOf[kind](name);
  }
  return strings.settings.shouldBe[jsonKind(fallback)](name);
}

function sameKind(name: string, fallback: unknown, value: unknown): boolean {
  if (Array.isArray(fallback)) {
    const kind = itemKind(name, fallback);
    return (
      Array.isArray(value) &&
      (kind === undefined ||
        value.every(
          (item) =>
            jsonKind(item) === kind &&
            (kind !== 'number' || Number.isFinite(item)),
        ))
    );
  }
  return (
    !Array.isArray(value) &&
    isObject(value) === isObject(fallback) &&
    typeof value === typeof fallback &&
    (typeof value !== 'number' || Number.isFinite(value))
  );
}

export const settingBounds: ReadonlyMap<string, readonly [number, number]> =
  new Map<string, readonly [number, number]>([
    ...toolSettingBounds,
    ...([
      ['fonts.lineHeight', lineHeightBounds],
      ['fonts.monospaceLineHeight', lineHeightBounds],
      ['cursor.width', cursorWidthBounds],
      ['text.tabSize', tabSizeBounds],
      ['scrolling.wheelRows', wheelRowsBounds],
      ['tabs.recentFolders', recentFoldersBounds],
      ['tooltips.delayMilliseconds', tipDelayBounds],
      ['tooltips.characterDelayMilliseconds', tipDelayBounds],
      ['notices.info.leastSeconds', noticeSecondsBounds],
      ['notices.info.mostSeconds', noticeSecondsBounds],
      ['notices.error.leastSeconds', noticeSecondsBounds],
      ['notices.error.mostSeconds', noticeSecondsBounds],
    ] satisfies readonly (readonly [
      SettingPath<Settings>,
      readonly [number, number],
    ])[]),
  ]);

const settingIntegers: ReadonlySet<string> = new Set<string>([
  ...toolSettingIntegers,
  ...([
    'tabs.recentFolders',
    'scrolling.wheelRows',
    'tooltips.delayMilliseconds',
    'tooltips.characterDelayMilliseconds',
    'cursor.width',
    'text.tabSize',
  ] satisfies readonly SettingPath<Settings>[]),
]);

export const settingChoices: ReadonlyMap<string, readonly string[]> = new Map<
  string,
  readonly string[]
>([
  ...toolSettingChoices,
  ...([
    ['theme', themes],
    ['cursor.style', cursorStyles],
  ] satisfies readonly (readonly [SettingPath<Settings>, readonly string[]])[]),
]);

const themed =
  /^(?:colors\.|fonts\.|radius$|scrolling\.scrollbarSize|tools\.[^.]+\.colors\.)/;

const themedItem = /\.colors\.[^.]+$/;

function itemProblems(
  template: JsonObject,
  item: unknown,
  name: string,
): Sentence[] {
  if (!isObject(item)) {
    return [strings.settings.shouldBe.object(name)];
  }
  const unknown = Object.keys(item)
    .filter((key) => !Object.hasOwn(template, key))
    .map((key) => strings.settings.unknown(`${name}.${key}`));
  const known = Object.entries(template).flatMap(([key, fallback]) => {
    const inner = `${name}.${key}`;
    if (!Object.hasOwn(item, key)) {
      return [strings.settings.missing(inner)];
    }
    const value = item[key];
    const pattern = inner.replaceAll(/\[\d+\]/g, '[]');
    const standIns = toolSettingStandIns.get(pattern);
    if (standIns?.some((standIn) => standIn === value)) {
      return [];
    }
    if (!sameKind(inner, fallback, value)) {
      return [
        standIns === undefined
          ? wrongKind(inner, fallback)
          : strings.settings.shouldBeListOrOneOf(inner, standIns),
      ];
    }
    const allowed = settingChoices.get(pattern);
    if (allowed && !allowed.some((choice) => choice === value)) {
      return [strings.settings.shouldBeOneOf(inner, allowed)];
    }
    const unfit =
      typeof value === 'string' && themedItem.test(inner)
        ? cssProblem(inner, value, fallback)
        : undefined;
    if (unfit !== undefined) {
      return [unfit];
    }
    return isObject(fallback) ? itemProblems(fallback, value, inner) : [];
  });
  return [...known, ...unknown];
}

function listProblems(
  template: JsonObject,
  value: unknown,
  name: string,
  fallback: unknown,
): Sentence[] {
  return Array.isArray(value)
    ? value.flatMap((item, index) =>
        itemProblems(template, item, `${name}[${index}]`),
      )
    : [wrongKind(name, fallback)];
}

function merge<T extends object>(
  defaults: T,
  overrides: JsonObject,
  prefix: string,
  problems: Sentence[],
): T {
  const fallbacks: JsonObject = Object.fromEntries(Object.entries(defaults));
  const accepted: JsonObject = {};
  for (const [key, value] of Object.entries(overrides)) {
    const name = `${prefix}${key}`;
    if (!Object.hasOwn(fallbacks, key)) {
      problems.push(strings.settings.unknown(name));
      continue;
    }
    const fallback = fallbacks[key];
    const parser = toolSettingParsers.get(name);
    const allowed = settingChoices.get(name);
    const minimum = toolSettingMinimums.get(name);
    const template: unknown = Array.isArray(fallback) ? fallback[0] : undefined;
    const unfit =
      typeof value !== 'string'
        ? undefined
        : name === 'saveFolder' && !isFullFolder(value)
          ? strings.settings.shouldBeFullFolder(name)
          : themed.test(name)
            ? cssProblem(name, value, fallback)
            : undefined;
    if (parser !== undefined) {
      const parsed = parser.parse(value, name);
      if (parsed.ok) {
        accepted[key] = parsed.value;
      } else {
        problems.push(...parsed.problems);
      }
    } else if (isObject(template)) {
      const issues = listProblems(template, value, name, fallback);
      if (issues.length > 0) {
        problems.push(...issues);
      } else {
        accepted[key] = value;
      }
    } else if (!sameKind(name, fallback, value)) {
      problems.push(wrongKind(name, fallback));
    } else if (allowed && !allowed.some((choice) => choice === value)) {
      problems.push(strings.settings.shouldBeOneOf(name, allowed));
    } else if (
      typeof value === 'number' &&
      settingBounds.has(name) &&
      (value < (settingBounds.get(name)?.[0] ?? -Infinity) ||
        value > (settingBounds.get(name)?.[1] ?? Infinity))
    ) {
      const [min, max] = settingBounds.get(name) ?? [0, 0];
      problems.push(strings.settings.shouldBeBetween(name, min, max));
    } else if (
      typeof value === 'number' &&
      minimum !== undefined &&
      value < minimum
    ) {
      problems.push(strings.settings.shouldBeAtLeast(name, minimum));
    } else if (
      typeof value === 'number' &&
      settingIntegers.has(name) &&
      !Number.isSafeInteger(value)
    ) {
      problems.push(strings.settings.shouldBeWholeNumber(name));
    } else if (unfit !== undefined) {
      problems.push(unfit);
    } else if (isObject(fallback) && isObject(value)) {
      accepted[key] = merge(fallback, value, `${name}.`, problems);
    } else {
      accepted[key] = value;
    }
  }
  return { ...defaults, ...accepted };
}

export function mergeSettings<T extends object>(
  defaults: T,
  overrides: unknown,
): { settings: T; problems: Sentence[] } {
  const problems: Sentence[] = [];
  if (!isObject(overrides)) {
    return {
      settings: defaults,
      problems: [strings.settings.notObject],
    };
  }
  const settings = merge(defaults, overrides, '', problems);
  return { settings, problems };
}
