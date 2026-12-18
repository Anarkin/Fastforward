import type { Sentence } from '../../lib/shared/sentences';
import { strings } from '../../lib/shared/strings';
import { isCssValue } from './settings';

const colorNames = new Set(
  `accentcolor accentcolortext activetext buttonborder buttonface buttontext
  canvas canvastext field fieldtext graytext highlight highlighttext linktext
  mark marktext selecteditem selecteditemtext visitedtext
  aliceblue antiquewhite aqua aquamarine azure beige bisque black
  blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate
  coral cornflowerblue cornsilk crimson currentcolor cyan darkblue darkcyan
  darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta
  darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen
  darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink
  deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen
  fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey
  honeydew hotpink indianred indigo ivory khaki lavender lavenderblush
  lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow
  lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen
  lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime
  limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid
  mediumpurple mediumseagreen mediumslateblue mediumspringgreen
  mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin
  navajowhite navy oldlace olive olivedrab orange orangered orchid
  palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff
  peru pink plum powderblue purple rebeccapurple red rosybrown royalblue
  saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue
  slateblue slategray slategrey snow springgreen steelblue tan teal thistle
  tomato transparent turquoise violet wheat white whitesmoke yellow
  yellowgreen`.split(/\s+/),
);

const sharedFunctions = new Set(['var', 'env']);

const mathFunctions = new Set([
  ...sharedFunctions,
  'calc',
  'min',
  'max',
  'clamp',
  'abs',
  'sign',
  'round',
  'mod',
  'rem',
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'atan2',
  'pow',
  'sqrt',
  'hypot',
  'log',
  'exp',
]);

const colorFunctions = new Set([
  ...sharedFunctions,
  'rgb',
  'rgba',
  'hsl',
  'hsla',
  'hwb',
  'lab',
  'lch',
  'oklab',
  'oklch',
  'color',
  'color-mix',
  'light-dark',
]);

const anyAllowedFunctions = new Set([...mathFunctions, ...colorFunctions]);

const functionStart = /^([a-z][a-z0-9-]*)\(/i;

const nestedCall = /([^\s(,+*/]+)\(/g;

function outerCallName(value: string): string | undefined {
  const start = functionStart.exec(value);
  if (start === null || !value.endsWith(')')) {
    return undefined;
  }
  const open = start[0].length - 1;
  let depth = 0;
  let quote: string | undefined;
  for (let at = open; at < value.length; at++) {
    const character = value[at];
    if (quote !== undefined) {
      if (character === quote) {
        quote = undefined;
      }
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
    } else if (character === '(') {
      depth += 1;
    } else if (character === ')') {
      depth -= 1;
      if (depth === 0) {
        return at === value.length - 1 ? start[1].toLowerCase() : undefined;
      }
    }
  }
  return undefined;
}

function unquoted(value: string): string {
  let result = '';
  let quote: string | undefined;
  for (const character of value) {
    if (quote !== undefined) {
      if (character === quote) {
        quote = undefined;
        result += ' ';
      }
    } else if (character === '"' || character === "'") {
      quote = character;
      result += ' ';
    } else {
      result += character;
    }
  }
  return result;
}

function isAllowedCall(
  value: string,
  outerAllowed: ReadonlySet<string>,
  innerAllowed: ReadonlySet<string>,
): boolean {
  const outer = outerCallName(value);
  if (outer === undefined || !outerAllowed.has(outer)) {
    return false;
  }
  const inner = unquoted(value.slice(outer.length + 1, -1));
  for (const match of inner.matchAll(nestedCall)) {
    if (!innerAllowed.has(match[1].toLowerCase())) {
      return false;
    }
  }
  return true;
}

const size =
  /^(?:\d+\.?\d*|\.\d+)(?:px|pt|pc|in|cm|mm|q|em|rem|ex|ch|lh|rlh|vw|vh|vmin|vmax)$/i;

const percentage = /^(?:\d+\.?\d*|\.\d+)%$/;

const hexLengths = new Set([3, 4, 6, 8]);

const isHex = (value: string) =>
  /^#[\da-f]+$/i.test(value) && hexLengths.has(value.length - 1);

const isColor = (value: string) =>
  isHex(value) || colorNames.has(value.toLowerCase());

const ofColors = /(?:^|\.)colors\./;

export function cssProblem(
  name: string,
  value: string,
  usual: unknown,
): Sentence | undefined {
  const { notCssValue, shouldBeSize, shouldBePercentage, shouldBeColor } =
    strings.settings;
  if (!isCssValue(value) || value.trim() === '') {
    return notCssValue(name);
  }
  const given = value.trim();
  if (typeof usual !== 'string') {
    return undefined;
  }
  if (size.test(usual)) {
    return size.test(given) ||
      isAllowedCall(given, mathFunctions, mathFunctions)
      ? undefined
      : shouldBeSize(name);
  }
  if (percentage.test(usual)) {
    return percentage.test(given) ||
      isAllowedCall(given, mathFunctions, mathFunctions)
      ? undefined
      : shouldBePercentage(name);
  }
  if (ofColors.test(name)) {
    return isColor(given) ||
      isAllowedCall(given, colorFunctions, anyAllowedFunctions)
      ? undefined
      : shouldBeColor(name);
  }
  return undefined;
}
