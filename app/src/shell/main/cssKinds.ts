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

const called = /^-?[a-z][a-z-]*\(.*\)$/i;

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
  if (called.test(given) || typeof usual !== 'string') {
    return undefined;
  }
  if (size.test(usual)) {
    return size.test(given) ? undefined : shouldBeSize(name);
  }
  if (percentage.test(usual)) {
    return percentage.test(given) ? undefined : shouldBePercentage(name);
  }
  return ofColors.test(name) && !isColor(given)
    ? shouldBeColor(name)
    : undefined;
}
