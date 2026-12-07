import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { afterAll, suite, test } from 'vitest';
import { strings } from '../../../../../lib/shared/strings';
import {
  mermaidDrawer,
  showDiagrams,
  type DrawDiagram,
} from '../../../../../tools/viewer/page/diagrams';

const { window } = new JSDOM('');
const { document } = window;

const svg = (width: number, height: number, label: string) =>
  `<svg id="d" width="100%" xmlns="http://www.w3.org/2000/svg" style="max-width: ${width}px;" viewBox="-8 -8 ${width} ${height}"><text>${label}</text></svg>`;

const preview = (...blocks: [string, string][]) => {
  const element = document.createElement('div');
  for (const [language, text] of blocks) {
    const pre = document.createElement('pre');
    const code = document.createElement('code');
    code.className = `language-${language}`;
    code.textContent = text;
    pre.append(code);
    element.append(pre);
  }
  return element;
};

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

const sourceOf = (src: string | null) =>
  decodeURIComponent(
    src?.replace(/^data:image\/svg\+xml;charset=utf-8,/, '') ?? '',
  );

const imageOf = (src: string | null | undefined) =>
  new window.DOMParser().parseFromString(
    sourceOf(src ?? null),
    'image/svg+xml',
  );

suite('Diagrams', () => {
  afterAll(() => window.close());

  test('draws each Mermaid code block as an image of its SVG sized by its view box, hiding its code and leaving other code blocks, so the styles a document puts in a diagram cannot reach the page', async () => {
    const element = preview(
      ['mermaid', 'graph TD\n  A --> B\n'],
      ['ts', 'const a = 1;\n'],
      ['mermaid', 'pie\n  "a" : 1\n'],
    );
    const drawn: string[] = [];
    showDiagrams(element, async () => async (source) => {
      drawn.push(source);
      return svg(drawn.length * 100, 50, source);
    });
    await settled();
    assert.deepStrictEqual(drawn, [
      'graph TD\n  A --> B\n',
      'pie\n  "a" : 1\n',
    ]);
    const [first, second] = element.querySelectorAll('.markdown-diagram img');
    const image = imageOf(first.getAttribute('src')).documentElement;
    assert.strictEqual(image.getAttribute('viewBox'), '-8 -8 100 50');
    assert.strictEqual(image.textContent, drawn[0]);
    assert.strictEqual(first.getAttribute('width'), '100');
    assert.strictEqual(first.getAttribute('height'), '50');
    assert.strictEqual(first.getAttribute('alt'), strings.diff.diagram);
    assert.strictEqual(second.getAttribute('width'), '200');
    const pres = [...element.querySelectorAll('pre')];
    assert.deepStrictEqual(
      pres.map((pre) => pre.hidden),
      [true, false, true],
    );
    assert.strictEqual(
      pres[0].previousElementSibling?.className,
      'markdown-diagram',
    );
  });

  test('writes the HTML of labels as XML, as an image of an SVG is read as XML, which takes no line break left open and no named entity', async () => {
    const element = preview(['mermaid', 'graph TD\n  A["One<br/>two"]\n']);
    showDiagrams(
      element,
      async () => async () =>
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 40"><foreignObject width="80" height="40"><div xmlns="http://www.w3.org/1999/xhtml"><span>One<br>two&nbsp;&amp;&lt;three&gt;</span></div></foreignObject></svg>',
    );
    await settled();
    const image = imageOf(
      element.querySelector('.markdown-diagram img')?.getAttribute('src'),
    );
    assert.strictEqual(image.querySelector('parsererror'), null);
    assert.strictEqual(image.getElementsByTagName('br').length, 1);
    assert.strictEqual(image.documentElement.textContent, 'Onetwo &<three>');
  });

  test('keeps the code of a diagram that fails to draw, saying it could not be drawn', async () => {
    const element = preview(['mermaid', 'graph nonsense\n']);
    showDiagrams(element, async () => async () => {
      throw new Error('Parse error on line 1');
    });
    await settled();
    const pre = element.querySelector('pre');
    assert.strictEqual(pre?.hidden, false);
    assert.strictEqual(pre?.previousElementSibling?.className, 'markdown-note');
    assert.strictEqual(
      pre?.previousElementSibling?.textContent,
      strings.diff.diagramFailed,
    );
    assert.strictEqual(element.querySelectorAll('img').length, 0);
  });

  test('puts the code back once left, drawing nothing that finishes later', async () => {
    const element = preview(
      ['mermaid', 'graph TD\n  A --> B\n'],
      ['mermaid', 'graph TD\n  C --> D\n'],
    );
    const late = Promise.withResolvers<string>();
    let drawn = 0;
    const leave = showDiagrams(element, async () => async () => {
      drawn++;
      return drawn === 1 ? svg(100, 50, 'first') : late.promise;
    });
    await settled();
    assert.strictEqual(element.querySelectorAll('img').length, 1);
    leave();
    late.resolve(svg(100, 50, 'second'));
    await settled();
    assert.strictEqual(element.querySelectorAll('.markdown-diagram').length, 0);
    assert.deepStrictEqual(
      [...element.querySelectorAll('pre')].map((pre) => pre.hidden),
      [false, false],
    );
  });

  test('loads nothing to draw with for a document without diagrams', async () => {
    let loaded = false;
    showDiagrams(preview(['ts', 'const a = 1;\n']), async () => {
      loaded = true;
      return async () => '';
    });
    await settled();
    assert.strictEqual(loaded, false);
  });

  test('draws with Mermaid at its strict security level, in the theme of the color scheme and the font of the page, keeping its error diagrams out of the page', async () => {
    const configs: unknown[] = [];
    const ids: string[] = [];
    const mermaid = {
      initialize: (config: unknown) => configs.push(config),
      render: async (id: string, source: string) => {
        ids.push(id);
        return { svg: `<svg>${source}</svg>`, diagramType: 'flowchart' };
      },
    };
    const draw: DrawDiagram = mermaidDrawer(mermaid, {
      dark: true,
      fontFamily: 'Segoe UI',
    });
    assert.strictEqual(await draw('graph TD'), '<svg>graph TD</svg>');
    await draw('pie');
    await mermaidDrawer(mermaid, { dark: false, fontFamily: 'Segoe UI' })(
      'graph LR',
    );
    assert.deepStrictEqual(configs, [
      {
        startOnLoad: false,
        securityLevel: 'strict',
        suppressErrorRendering: true,
        theme: 'dark',
        fontFamily: 'Segoe UI',
      },
      {
        startOnLoad: false,
        securityLevel: 'strict',
        suppressErrorRendering: true,
        theme: 'default',
        fontFamily: 'Segoe UI',
      },
    ]);
    assert.strictEqual(new Set(ids).size, 3);
  });

  test('skips drawing and suppresses drawer errors when left before drawer resolves', async () => {
    const element = preview(['mermaid', 'graph TD\n  A --> B\n']);
    const pending = Promise.withResolvers<DrawDiagram>();
    let called = 0;
    const leave = showDiagrams(element, () => pending.promise);
    leave();
    pending.resolve(async () => {
      called++;
      return svg(100, 50, 'late');
    });
    await settled();
    assert.strictEqual(called, 0);

    const rejected = Promise.withResolvers<DrawDiagram>();
    const reported: unknown[] = [];
    const savedReport = globalThis.reportError;
    globalThis.reportError = (error: unknown) => {
      reported.push(error);
    };
    try {
      const leaveRejected = showDiagrams(element, () => rejected.promise);
      leaveRejected();
      rejected.reject(new Error('load failed'));
      await settled();
      assert.deepStrictEqual(reported, []);
    } finally {
      globalThis.reportError = savedReport;
    }
  });

  test('serializes initialize and render across concurrent mermaidDrawers so one theme never clobbers an in-flight render', async () => {
    const events: string[] = [];
    const firstRender = Promise.withResolvers<{
      svg: string;
      diagramType: string;
    }>();
    let renders = 0;
    const mermaid = {
      initialize: (config: { readonly theme?: string }) => {
        events.push(`init:${config.theme ?? ''}`);
      },
      render: async (_id: string, source: string) => {
        renders++;
        events.push(`render-start:${source}`);
        if (renders === 1) {
          const result = await firstRender.promise;
          events.push(`render-end:${source}`);
          return result;
        }
        events.push(`render-end:${source}`);
        return { svg: `<svg>${source}</svg>`, diagramType: 'flowchart' };
      },
    };
    const dark = mermaidDrawer(mermaid, { dark: true, fontFamily: 'Segoe UI' });
    const light = mermaidDrawer(mermaid, {
      dark: false,
      fontFamily: 'Segoe UI',
    });
    const first = dark('A');
    const second = light('B');
    await settled();
    assert.deepStrictEqual(events, ['init:dark', 'render-start:A']);
    firstRender.resolve({ svg: '<svg>A</svg>', diagramType: 'flowchart' });
    assert.deepStrictEqual(await Promise.all([first, second]), [
      '<svg>A</svg>',
      '<svg>B</svg>',
    ]);
    assert.deepStrictEqual(events, [
      'init:dark',
      'render-start:A',
      'render-end:A',
      'init:default',
      'render-start:B',
      'render-end:B',
    ]);
  });

  test('notifies onChange once a diagram hides its source pre block', async () => {
    const element = preview(['mermaid', 'graph TD\n  A --> B\n']);
    let changes = 0;
    showDiagrams(
      element,
      async () => async () => svg(100, 50, 'ok'),
      () => {
        assert.strictEqual(element.querySelector('pre')?.hidden, true);
        changes++;
      },
    );
    await settled();
    assert.strictEqual(changes, 1);
  });
});
