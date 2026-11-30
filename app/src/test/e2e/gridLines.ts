export const gridRuler = '....:....1....:....2....:....3....:....4|';

export const gridLines = [
  gridRuler,
  ...(
    [
      ['😀', 2],
      ['😀'.repeat(10), 20],
      ['🎉 🎉 🎉 🎉 🎉 party', 20],
      ['中文中文中文', 12],
      ['日本語のテキスト', 16],
      ['한국어 텍스트', 13],
      ['😀😀😀 中文中文 abc', 19],
      ['Árvíztűrő tükörfúrógép', 22],
      ['👨‍👩‍👧‍👦 family of four', 17],
      ['⚠ text      ⚠️ emoji', 20],
      ['🇭🇺 flag', 7],
      ['1️⃣ keycap', 9],
      ['👍🏽 skin tone', 12],
      ['Café au lait', 12],
      ['ＡＢＣ fullwidth', 16],
      ['├── ★ → ± ° …', 13],
      ['abcd\t', 8],
      ['abc😀\t', 8],
      ['😀😀\t', 8],
      ['x😀😀😀\t', 8],
      ['ab中\t', 8],
      ['中中中\t', 8],
    ] as const
  ).map(([text, columns]) => `${text}${' '.repeat(40 - columns)}|`),
];
