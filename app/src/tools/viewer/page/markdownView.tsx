import { clicked } from '../../../lib/shared/keymap';
import { viewerKeymap } from './keymap';
import { signedRegion } from '../../../lib/page/signedCopy';
import {
  useEffect,
  useContext,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { mermaidDrawer, showDiagrams } from './diagrams';
import { markdownRenderer, type Render } from './markdownRender';
import { onceMade } from '../../../lib/page/onceMade';
import { colorCode } from '../../../components/syntax/page/colorer';
import { elementWidths, fontOf, spacingOf } from '../../../lib/page/textWidths';
import { useCellTable, type CellTable } from '../../../lib/page/cellTable';
import { useRezoomed } from '../../../lib/page/zoomKeys';
import { fontDotLook } from '../../../lib/page/dotLook';
import { watchDevicePixels } from '../../../lib/page/devicePixels';
import { useShell } from '../../../shell/page/store';
import { CodeBlocks } from './codeBlocks';
import { MarkdownOccurrences } from './markdownOccurrences';
import type { CodeLook } from './codeCells';
import { copiedMarkdown } from './markdownCopy';
import { showBlocks, showImages, type MarkdownImages } from './markdownBlocks';
import { createPortal } from 'react-dom';
import { ScrollbarMarks } from '../../../lib/page/scrollbarMarks';
import { shareSeen } from '../../../lib/page/scrollbarTicks';
import type { ScrollbarMark } from '../../../lib/page/trackMarks';
import { markdownMarks } from './markdownMarks';
import type { FindRange } from '../../../lib/shared/textMatches';
import {
  collectMarkdownParts,
  markdownMatches,
  markdownMatchesFromParts,
  matchSpans,
  revealMarkdownMatch,
  showMarkdownMatches,
  type MarkdownMatch,
  type MarkdownPart,
} from './markdownFind';
import type { MarkdownFindControls } from './markdownFinds';
import {
  plainSearch,
  usesPattern,
  type Search,
} from '../../../lib/shared/searchOptions';
import { documentLink, type DocumentLink } from './documentLinks';
import { anchorAttribute, linkAttribute } from './markdownRender';
import { PathMenuContext } from '../../../lib/page/pathMenu';
import { clipboardText } from '../../../lib/shared/clipboardText';

const codeLanguage = /(?:^|\s)language-(\S+)/;

const drawnCode = 'pre > code:not(.language-mermaid)';

function drawCodeBlocks(element: Element, blocks: CodeBlocks): () => void {
  const leaving = new AbortController();
  for (const code of element.querySelectorAll<HTMLElement>(drawnCode)) {
    const language = codeLanguage.exec(code.className)?.[1];
    const text = code.textContent;
    blocks.add(code, text);
    if (language === undefined) {
      continue;
    }
    void colorCode(language, text, leaving.signal).then((lines) => {
      if (!leaving.signal.aborted && lines) {
        blocks.colored(code, lines);
      }
    });
  }
  return () => {
    leaving.abort();
    blocks.removeIn(element);
  };
}

function codeLookOf(
  code: Element,
  widths: ReturnType<typeof elementWidths>,
  showWhitespace: boolean,
  marking: boolean,
): CodeLook | undefined {
  if (widths === undefined) {
    return undefined;
  }
  const family = fontOf(code);
  return {
    font: { char: widths.char, family, spacing: spacingOf(code) },
    dotLook: fontDotLook(family, widths.char, 1 / devicePixelRatio),
    widths,
    showWhitespace,
    marking,
  };
}

function relook(
  blocks: CodeBlocks | undefined,
  element: Element,
  table: CellTable | undefined,
  showWhitespace: boolean,
  marking: boolean,
): void {
  const first = element.querySelector(drawnCode);
  if (first !== null && table !== undefined) {
    blocks?.relooked(
      codeLookOf(first, elementWidths(first, table), showWhitespace, marking),
    );
  }
}

let loaded: Render | undefined;

const loadRenderer = onceMade(() =>
  Promise.all([import('dompurify'), import('markdown-it')]).then(
    ([{ default: purify }, { default: markdownIt }]) => {
      const render = markdownRenderer(purify(window), markdownIt);
      loaded = render;
      return render;
    },
  ),
);

function useRenderer(): Render | undefined {
  const [render, setRender] = useState(() => loaded);
  useEffect(() => {
    if (render) {
      return undefined;
    }
    let live = true;
    loadRenderer().then((ready) => {
      if (live) {
        setRender(() => ready);
      }
    }, reportError);
    return () => {
      live = false;
    };
  }, [render]);
  return render;
}

const noImages = () => undefined;

const loadMermaid = onceMade(() =>
  import('mermaid').then(({ default: mermaid }) => mermaid),
);

const darkScheme = '(prefers-color-scheme: dark)';

function useDark(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const query = matchMedia(darkScheme);
      query.addEventListener('change', changed);
      return () => query.removeEventListener('change', changed);
    },
    () => matchMedia(darkScheme).matches,
    () => false,
  );
}

function stopDrawing(blocks: Map<Element, () => void>): void {
  for (const stop of blocks.values()) {
    stop();
  }
  blocks.clear();
}

const noMatches: readonly MarkdownMatch[] = [];

const noMarks: {
  readonly ticks: readonly ScrollbarMark[];
  readonly seen: number;
} = { ticks: [], seen: 1 };

export interface MarkdownLinks {
  readonly document: string;
  readonly follow: (link: DocumentLink) => void;
  readonly anchor?: string | undefined;
  readonly anchored?: () => void;
}

const slashed = (path: string) => path.replaceAll('\\', '/');

function headingOf(element: Element, anchor: string): Element | undefined {
  const headings = [...element.querySelectorAll(`[${anchorAttribute}]`)];
  const named = (name: string) =>
    headings.find((heading) => heading.getAttribute(anchorAttribute) === name);
  return named(anchor) ?? named(anchor.toLowerCase());
}

function scrolledTo(element: Element, anchor: string): boolean {
  const heading = headingOf(element, anchor);
  const scroller = element.closest('.viewer-body');
  if (heading === undefined || scroller === null) {
    return false;
  }
  scroller.scrollTop +=
    heading.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
  return true;
}

function linkAt(
  element: Element | null,
  event: React.MouseEvent,
  document: string,
): DocumentLink | undefined {
  const path = event.nativeEvent.composedPath();
  const link = [
    ...(element?.querySelectorAll(`a[${linkAttribute}]`) ?? []),
  ].find((each) => path.includes(each));
  const href = link?.getAttribute(linkAttribute);
  return href === null || href === undefined
    ? undefined
    : documentLink(document, href);
}

export function MarkdownPane({
  text,
  images,
  find,
  links,
  allAsked = 0,
  fontSize,
}: {
  text: string | undefined;
  images: MarkdownImages | undefined;
  find?: MarkdownFindControls | undefined;
  links?: MarkdownLinks | undefined;
  allAsked?: number;
  fontSize?: number | undefined;
}) {
  const render = useRenderer();
  const table = useCellTable();
  const dark = useDark();
  const imagePathOf = images?.path;
  const imageUrlOf = images?.url;
  const html = useMemo(() => {
    if (!render || text === undefined || table === undefined) {
      return undefined;
    }
    return render(text, imagePathOf ?? noImages);
  }, [render, text, imagePathOf, table]);
  const showWhitespace = useShell((state) => state.textView.showWhitespace);
  const marking = useShell((state) => state.textView.highlightOccurrences);
  const content = useRef<HTMLDivElement>(null);
  const allDone = useRef(allAsked);
  useEffect(() => {
    const shown = content.current;
    if (allAsked !== allDone.current && shown !== null) {
      shown.ownerDocument.getSelection()?.selectAllChildren(shown);
    }
    allDone.current = allAsked;
  }, [allAsked]);
  const code = useRef<CodeBlocks>(undefined);
  const copies = useRef<MarkdownOccurrences>(undefined);
  useEffect(() => {
    const shown = content.current;
    if (shown === null) {
      return undefined;
    }
    const copying = (event: ClipboardEvent) => {
      const selection = shown.ownerDocument.getSelection();
      const copied =
        selection === null
          ? undefined
          : copiedMarkdown(
              selection,
              shown.querySelectorAll(drawnCode),
              (each) => code.current?.textOf(each),
            );
      if (copied !== undefined) {
        event.preventDefault();
        event.clipboardData?.setData(
          'text/plain',
          clipboardText(copied, document.documentElement.dataset.platform),
        );
      }
    };
    shown.ownerDocument.addEventListener('copy', copying);
    return () => shown.ownerDocument.removeEventListener('copy', copying);
  }, []);
  const drawn = useRef(new Map<Element, () => void>());
  const drawnDark = useRef(dark);
  const showDocumentImages = useEffectEvent((element: ParentNode) => {
    if (imageUrlOf !== undefined) {
      showImages(element, imageUrlOf);
    }
  });
  const query = find?.query ?? '';
  const options = find?.options ?? plainSearch;
  const current = find?.current ?? 0;
  const jump = find?.jump ?? 0;
  const matches = useRef(noMatches);
  const shownAt = useRef(current);
  const [marks, setMarks] = useState(noMarks);
  const [frame, setFrame] = useState<Element | null>(null);
  const remarked = useEffectEvent(() => {
    const scroller = content.current?.closest('.viewer-body');
    if (!scroller) {
      return;
    }
    setFrame(scroller.parentElement);
    setMarks(
      matches.current.length === 0 ||
        scroller.scrollHeight <= scroller.clientHeight
        ? noMarks
        : {
            ticks: markdownMarks(
              matchSpans(matches.current, code.current, scroller),
              scroller.scrollHeight,
              scroller.clientHeight,
              matchSpans(
                matches.current.slice(shownAt.current, shownAt.current + 1),
                code.current,
                scroller,
              )[0],
            ),
            seen: shareSeen(scroller.scrollHeight, scroller.clientHeight),
          },
    );
  });
  const marked = useEffectEvent((at: number) => {
    shownAt.current = Math.min(at, matches.current.length - 1);
    showMarkdownMatches(
      matches.current,
      shownAt.current,
      code.current,
      query !== '',
    );
  });
  const found = useEffectEvent((count: number) => find?.onFound(count));
  const cancelFind = useRef<() => void>(undefined);
  const findToken = useRef(0);
  const pendingReveal = useRef(false);
  const applyPattern = useEffectEvent(
    (
      token: number,
      parts: readonly MarkdownPart[],
      ranges: readonly (readonly FindRange[])[],
    ) => {
      if (
        findToken.current !== token ||
        content.current?.isConnected !== true
      ) {
        return;
      }
      cancelFind.current = undefined;
      matches.current = markdownMatchesFromParts(parts, ranges);
      marked(current);
      found(matches.current.length);
      remarked();
      if (pendingReveal.current) {
        pendingReveal.current = false;
        revealMarkdownMatch(
          matches.current[shownAt.current],
          code.current,
          content.current?.closest('.viewer-body') ?? null,
        );
      }
    },
  );
  const searchAgain = useEffectEvent(
    (shown: {
      readonly html: string | undefined;
      readonly redrawnBy: readonly unknown[];
      readonly search: Search;
    }) => {
      cancelFind.current?.();
      cancelFind.current = undefined;
      const token = ++findToken.current;
      const element = content.current;
      if (!element || shown.html === undefined) {
        return;
      }
      if (usesPattern(shown.search) && find?.findPattern !== undefined) {
        matches.current = noMatches;
        marked(0);
        remarked();
        copies.current?.marks(false);
        const parts = collectMarkdownParts(element, (each) =>
          code.current?.textOf(each),
        );
        if (parts.length === 0) {
          pendingReveal.current = false;
          found(0);
          return;
        }
        let settled = false;
        const stop = find.findPattern(
          parts.map((part) => part.text),
          shown.search.query,
          shown.search.options,
          (ranges) => {
            settled = true;
            applyPattern(token, parts, ranges);
          },
        );
        if (!settled && findToken.current === token) {
          cancelFind.current = stop;
        }
        return;
      }
      pendingReveal.current = false;
      matches.current = markdownMatches(
        element,
        (each) => code.current?.textOf(each),
        shown.search.query,
        shown.search.options,
      );
      marked(current);
      found(matches.current.length);
      remarked();
      copies.current?.marks(marking && shown.search.query === '');
    },
  );
  const diagramsChanged = useEffectEvent(() =>
    searchAgain({
      html,
      redrawnBy: [dark, table, showWhitespace, marking, fontSize],
      search: { query, options },
    }),
  );
  useLayoutEffect(() => {
    const element = content.current;
    if (!element || html === undefined) {
      return;
    }
    if (drawnDark.current !== dark) {
      stopDrawing(drawn.current);
      element.replaceChildren();
      drawnDark.current = dark;
    }
    const { added, removed } = showBlocks(element, html);
    for (const block of removed) {
      drawn.current.get(block)?.();
      drawn.current.delete(block);
    }
    const drawer = () =>
      loadMermaid().then((mermaid) =>
        mermaidDrawer(mermaid, {
          dark,
          fontFamily: getComputedStyle(element).fontFamily,
        }),
      );
    const occurrences = (copies.current ??= new MarkdownOccurrences(
      element,
      (each) => code.current?.textOf(each),
      () => code.current,
    ));
    const blocks = (code.current ??= new CodeBlocks(
      element,
      occurrences.chosen,
    ));
    relook(blocks, element, table, showWhitespace, marking);
    for (const block of added) {
      const stopColoring = drawCodeBlocks(block, blocks);
      const stopDiagrams = showDiagrams(block, drawer, () => diagramsChanged());
      drawn.current.set(block, () => {
        stopColoring();
        stopDiagrams();
      });
    }
    showDocumentImages(element);
  }, [html, dark, table, showWhitespace, marking]);
  useRezoomed(fontSize, () => {
    if (content.current !== null) {
      relook(code.current, content.current, table, showWhitespace, marking);
    }
  });
  useEffect(() => {
    const shown = content.current;
    const display = shown?.ownerDocument.defaultView;
    if (
      shown === null ||
      display === null ||
      display === undefined ||
      typeof display.matchMedia !== 'function'
    ) {
      return undefined;
    }
    return watchDevicePixels(() => {
      relook(code.current, shown, table, showWhitespace, marking);
    }, display);
  }, [table, showWhitespace, marking]);
  useLayoutEffect(
    () =>
      searchAgain({
        html,
        redrawnBy: [dark, table, showWhitespace, marking, fontSize],
        search: { query, options },
      }),
    [html, dark, table, showWhitespace, marking, fontSize, query, options],
  );
  useLayoutEffect(() => {
    marked(current);
    remarked();
  }, [current]);
  useEffect(() => {
    const element = content.current;
    const scroller = element?.closest('.viewer-body');
    const Observer = element?.ownerDocument.defaultView?.ResizeObserver;
    if (!element || !scroller || Observer === undefined) {
      return undefined;
    }
    const observer = new Observer(() => remarked());
    observer.observe(element);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, []);
  const jumped = useRef(jump);
  useEffect(() => {
    if (jumped.current === jump) {
      return;
    }
    jumped.current = jump;
    if (cancelFind.current !== undefined) {
      pendingReveal.current = true;
      return;
    }
    pendingReveal.current = false;
    revealMarkdownMatch(
      matches.current[shownAt.current],
      code.current,
      content.current?.closest('.viewer-body') ?? null,
    );
  }, [jump]);
  useEffect(() => {
    const element = content.current;
    const blocks = drawn.current;
    return () => {
      cancelFind.current?.();
      cancelFind.current = undefined;
      pendingReveal.current = false;
      findToken.current += 1;
      showMarkdownMatches(noMatches, 0, code.current, false);
      copies.current?.dispose();
      copies.current = undefined;
      stopDrawing(blocks);
      code.current?.dispose();
      code.current = undefined;
      element?.replaceChildren();
    };
  }, []);
  useLayoutEffect(() => {
    if (content.current && html !== undefined && imageUrlOf !== undefined) {
      showImages(content.current, imageUrlOf);
    }
  }, [html, imageUrlOf]);
  const anchor = links?.anchor;
  const anchored = useEffectEvent(() => links?.anchored?.());
  useEffect(() => {
    const element = content.current;
    if (element && html !== undefined && anchor !== undefined) {
      scrolledTo(element, anchor);
      anchored();
    }
  }, [html, anchor]);
  const openPathMenu = useContext(PathMenuContext);
  const followed = (event: React.MouseEvent) => {
    const link =
      links === undefined
        ? undefined
        : linkAt(content.current, event, links.document);
    if (
      links === undefined ||
      link === undefined ||
      clicked(viewerKeymap.followLink, event) === undefined
    ) {
      return;
    }
    event.preventDefault();
    const element = content.current;
    if (slashed(link.path) === slashed(links.document)) {
      if (element) {
        scrolledTo(element, link.anchor);
      }
      return;
    }
    links.follow(link);
  };
  const askedMenu = (event: React.MouseEvent) => {
    const link =
      links === undefined
        ? undefined
        : linkAt(content.current, event, links.document);
    if (
      link === undefined ||
      slashed(link.path) === slashed(links?.document ?? '')
    ) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    openPathMenu({
      path: link.path,
      file: true,
      at: { x: event.clientX, y: event.clientY },
    });
  };
  return (
    <div className="markdown-pane">
      <div
        ref={content}
        className="markdown"
        {...signedRegion}
        onClick={followed}
        onContextMenu={askedMenu}
      />
      {frame !== null &&
        marks.ticks.length > 0 &&
        createPortal(
          <ScrollbarMarks marks={marks.ticks} seen={marks.seen} />,
          frame,
        )}
    </div>
  );
}
