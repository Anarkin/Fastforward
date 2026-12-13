import * as assert from 'node:assert';
import { createElement } from 'react';
import { cascaded, type States } from '../../../helpers/cascade';
import { columnTitle } from '../../../helpers/styleMarkup';
import { stylesheet } from '../../../helpers/pageSources';
import {
  rendered,
  withClass,
  type MarkupElement,
} from '../../../helpers/markup';

export const css = stylesheet();

export function keyframe(name: string, at: string): string | undefined {
  return new RegExp(
    String.raw`@keyframes ${name} \{\s*${at} \{([^}]*)\}\s*\}`,
  ).exec(css)?.[1];
}

export const noop = () => undefined;

export function buttonsWidth(
  column: React.ReactElement,
  bare: React.ReactElement,
  count: number,
  side: 'left' | 'right' = 'left',
): number {
  const title = columnTitle(column);
  const actions = rendered(
    createElement('div', { className: 'column-actions toolbar' }),
  );
  const [edge, gap] =
    side === 'left'
      ? [
          cascaded(withClass(title, 'column-start'), 'left'),
          cascaded(withClass(title, 'toolbar'), 'gap'),
        ]
      : [cascaded(actions, 'right'), cascaded(actions, 'gap')];
  const button = cascaded(withClass(title, 'nav-button'), 'width');
  const clearance = paddingOf(columnTitle(bare))[side];
  return (
    parseFloat(edge ?? '') +
    count * parseFloat(button ?? '') +
    (count - 1) * parseFloat(gap ?? '') +
    parseFloat(clearance)
  );
}

export function columnEdge(columns: React.ReactElement): string {
  const edge = withClass(rendered(columns), 'column');
  assert.strictEqual(
    cascaded(edge, 'box-shadow', after),
    'inset 0 0 0 var(--frame-line) var(--color-border)',
  );
  assert.strictEqual(
    cascaded(edge, '--frame-line', after),
    'var(--column-line)',
  );
  const line = cascaded(edge, '--column-line') ?? '';
  return (
    /^round\((\d+px), var\(--device-pixel, 1px\)\)$/.exec(line)?.[1] ?? line
  );
}

export function pixels(value: string | undefined): number {
  const match = /^calc\((.*)\)$/.exec(value ?? '');
  assert.ok(match, value);
  return match[1]
    .split('+')
    .map((term) =>
      term
        .split('*')
        .map((factor) => parseFloat(factor))
        .reduce((product, factor) => product * factor, 1),
    )
    .reduce((sum, term) => sum + term, 0);
}

export const currentMatch = {
  color: 'var(--color-search-match-current-foreground)',
  background: 'var(--color-search-match-current)',
  'box-shadow': undefined,
};

export const compact = (value: string | undefined) =>
  value?.replace(/\(\s+/g, '(').replace(/\s+\)/g, ')');

export function looks(
  element: MarkupElement | undefined,
  expected: Readonly<Record<string, string | undefined>>,
  states?: States,
): void {
  assert.ok(element);
  assert.deepStrictEqual(
    Object.fromEntries(
      Object.keys(expected).map((property) => [
        property,
        cascaded(element, property, states),
      ]),
    ),
    expected,
    element.classes.join(' '),
  );
}

export function looksAlike(
  element: MarkupElement,
  properties: readonly string[],
  states: States,
  other: States = {},
): void {
  looks(
    element,
    Object.fromEntries(
      properties.map((property) => [
        property,
        cascaded(element, property, other),
      ]),
    ),
    states,
  );
}

export const body = rendered(createElement('body'));

export function bodyVariable(name: string): string | undefined {
  return cascaded(body, `--${name}`);
}

export function sidesOf(element: MarkupElement, property: string) {
  const values = [''];
  let depth = 0;
  for (const char of cascaded(element, property) ?? '0') {
    depth += Number(char === '(') - Number(char === ')');
    if (depth === 0 && char === ' ') {
      values.push('');
    } else {
      values[values.length - 1] += char;
    }
  }
  const [top, right = top, bottom = top, left = right] = values;
  return { top, right, bottom, left };
}

const defaultVariables: Readonly<Record<string, string>> = {
  'device-pixel': '1px',
  'font-size': '12px',
  'line-height': '1.5',
};

function sumOf(expression: string): number {
  const normalized = expression
    .trim()
    .replaceAll('--', '+ ')
    .replaceAll(/-\s*\+/g, '- ')
    .replaceAll(/\+\s*-/g, '- ');
  if (normalized === '') {
    return 0;
  }
  return normalized
    .split(/\s+(?=[+-]\s)/)
    .map((term) => {
      const sign = term.startsWith('-') ? -1 : 1;
      return (
        sign *
        term
          .replace(/^[+-]\s*/, '')
          .split('*')
          .map((factor) => parseFloat(factor))
          .reduce((product, factor) => product * factor, 1)
      );
    })
    .reduce((total, term) => total + term, 0);
}

export function lengthOf(
  value: string | undefined,
  variables?: Readonly<Record<string, string>>,
): number {
  const scope =
    variables === undefined
      ? defaultVariables
      : { ...defaultVariables, ...variables };
  let resolved = (value ?? '').replace(/env\([\w-]+, ([^)]*)\)/g, '$1');
  while (resolved.includes('var(--')) {
    resolved = resolved.replace(
      /var\(--([\w-]+)(?:,\s*([^()]+))?\)/g,
      (_, name: string, fallback?: string) =>
        `(${scope[name] ?? bodyVariable(name) ?? fallback ?? '0'})`,
    );
  }
  resolved = resolved.replaceAll(/\bcalc\(/g, '(');
  for (
    let pass = 0;
    pass < 20 && (resolved.includes('(') || resolved.includes('round('));
    pass++
  ) {
    resolved = resolved.replace(
      /round\(([^(),]+),\s*([^(),]+)\)/g,
      (_, target: string, step: string) => {
        const unit = sumOf(step);
        return String(Math.round(sumOf(target) / unit) * unit);
      },
    );
    resolved = resolved.replace(/(?<!round)\(([^()]*)\)/g, (_, inner: string) =>
      String(sumOf(inner)),
    );
  }
  return sumOf(resolved);
}

export function paddingOf(element: MarkupElement) {
  return sidesOf(element, 'padding');
}

export function halved(length: string | undefined): string {
  return length?.startsWith('var(') === true
    ? `calc(${length} / 2)`
    : `${parseFloat(length ?? '') / 2}px`;
}

export function deviceRounded(name: string): number {
  let value = bodyVariable(name) ?? '';
  while (/^var\(--([\w-]+)\)$/.test(value)) {
    value = bodyVariable(value.slice(6, -1)) ?? '';
  }
  const match = /^round\((\d+)px, var\(--device-pixel, 1px\)\)$/.exec(value);
  assert.ok(match, name);
  return Number(match[1]);
}

export function layer(element: MarkupElement, states?: States): number {
  return Number(cascaded(element, 'z-index', states));
}

export const hovered = { hover: true } as const;
export const focused = { focus: true } as const;
export const after = { pseudoElement: '::after' };
export const before = { pseudoElement: '::before' };

export function unwrapped(value: string | undefined): string {
  return (value ?? '')
    .replaceAll(/\(\s+/g, '(')
    .replaceAll(/\s+\)/g, ')')
    .replaceAll(/\s+/g, ' ');
}
