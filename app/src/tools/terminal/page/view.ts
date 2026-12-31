import { parsedColor } from '../../../components/cells/page/cellColors';
import { withoutPasteMarks } from './pasted';
import type { UnicodeGraphemesAddon } from '@xterm/addon-unicode-graphemes';
import type { WebglAddon } from '@xterm/addon-webgl';
import type { IDecoration, IMarker, Terminal } from '@xterm/xterm';
import { terminalKey } from './keys';
import { snapOffset, watchDevicePixels } from '../../../lib/page/devicePixels';
import { dialogHoldsFocus } from '../../../lib/page/modalDialog';
import { rowGlide } from '../../../lib/page/glide';
import type { ScrollSettings } from '../../../lib/page/scrollSettings';
import { notchesOf, type Wheel } from '../../../lib/page/wheelTurns';
import {
  pressedAlone,
  wheeled,
  type Modifiers,
} from '../../../lib/shared/keymap';
import { terminalKeymap } from './keymap';
import {
  CursorThemeColor,
  opaqueHexOf,
  terminalTheme,
  withHiddenCursor,
} from './theme';
import { firstFrom, screenMatches, type ScreenMatch } from './screenFind';
import { FindMarks } from './findMarks';
import { maxMatches } from '../../../lib/shared/textMatches';
import type { SearchOptions } from '../../../lib/shared/searchOptions';
import type { MatchesFound } from '../../../lib/shared/textMatches';
import { cellOf, cellsOf } from './cells';
import { gridWithin } from './grid';
import { seenScreen } from './seen';
import { attachSeenProbe } from '../../../lib/page/seenProbes';
import { type TerminalToWebview } from '../shared/protocol';
import { inputChunks } from './inputChunks';
import { limitCounts } from '../shared/limitedCounts';
import { resizeKeepingCursor } from '../shared/resizing';
import { sizeWithin } from '../shared/size';
import type { WindowsPty } from '../shared/protocol';
import { windowsPtyOptions } from '../shared/windowsPty';
import type { FromScreen } from './store';
import type { CursorLook } from '../../../lib/shared/cursorSettings';
import { cursorOptions, drawnByPage, PageCursor } from './pageCursor';
import { PlaceReports } from './placeReports';
import {
  proxyElements,
  scrollProxy,
  type ScrollProxy,
} from '../../../lib/page/scrollProxies';
import { inNextFrame } from '../../../lib/page/afterPaint';
import { setWheeled } from '../../../lib/page/scrollbarLinks';
import { lineAt, scrolledBack } from './scrolledBack';
import { stepped, type Heading } from './lineSteps';
import { TerminalWriteQueue } from './writeQueue';

const resizeDelay = 50;
const webglRecoveryDelays: readonly number[] = [100, 300, 1000, 3000];
const webglStableDelay = 10_000;

export interface Xterm {
  readonly Terminal: typeof Terminal;
  readonly WebglAddon: typeof WebglAddon;
  readonly UnicodeGraphemesAddon: typeof UnicodeGraphemesAddon;
}

let loadedXterm: Promise<Xterm> | undefined;

export function loadXterm(): Promise<Xterm> {
  loadedXterm ??= Promise.all([
    import('@xterm/xterm'),
    import('@xterm/addon-webgl'),
    import('@xterm/addon-unicode-graphemes'),
  ])
    .then(([xterm, webgl, unicode]) => ({
      Terminal: xterm.Terminal,
      WebglAddon: webgl.WebglAddon,
      UnicodeGraphemesAddon: unicode.UnicodeGraphemesAddon,
    }))
    .catch((error: unknown) => {
      loadedXterm = undefined;
      throw error;
    });
  return loadedXterm;
}

export function screenMargin(left: number, top: number, ratio: number): string {
  return `${snapOffset(top, ratio)}px 0 0 ${snapOffset(left, ratio)}px`;
}

export function screenMarginAt(
  box: { readonly left: number; readonly top: number },
  margin: { readonly left: string; readonly top: string },
  ratio: number,
): string {
  return screenMargin(
    box.left - parseFloat(margin.left),
    box.top - parseFloat(margin.top),
    ratio,
  );
}

export interface WheelScreen {
  readonly buffer: 'normal' | 'alternate';
  readonly mouse: string;
}

const untaken = ({ buffer, mouse }: WheelScreen) =>
  buffer === 'normal' && mouse === 'none';

export function wheelZooms(wheel: Modifiers, screen: WheelScreen): boolean {
  const zooms = wheeled(terminalKeymap.wheelZoom, wheel);
  return zooms === 'always' || (zooms === 'untaken' && untaken(screen));
}

export function wheelLines(
  wheel: Wheel & Modifiers,
  screen: WheelScreen,
  perNotch: number,
): number | undefined {
  const notches = notchesOf(wheel);
  return notches !== undefined && pressedAlone(wheel) && untaken(screen)
    ? notches * perNotch
    : undefined;
}

const glideOf = (smooth: boolean) => (smooth ? rowGlide : 0);

export interface TerminalViewOptions {
  readonly tab: string;
  readonly scrollback: number;
  readonly minimumContrastRatio: number;
  readonly windowsPty: WindowsPty | undefined;
  readonly post: (message: FromScreen) => void;
  readonly onCopy: (text: string) => void;
  readonly scrolling: () => ScrollSettings;
  readonly zoomed: () => boolean;
  readonly cursor: CursorLook;
  readonly onFind: (selected: string) => void;
  readonly onFound: (found: MatchesFound) => void;
}

const highlightLimit = 1000;

const briefScan = 8;

const restsPerScan = 4;

export class TerminalView {
  private readonly terminal: Terminal;
  private finding:
    { readonly query: string; readonly options: SearchOptions } | undefined;
  private matches: readonly ScreenMatch[] = [];
  private currentMatch = 0;
  private highlights: (IMarker | IDecoration)[] = [];
  private refinding = 0;
  private refindingLater: ReturnType<typeof setTimeout> | undefined;
  private refindFrom = 0;
  private currentMarker: IMarker | undefined;
  private readonly cursor: PageCursor;
  private readonly place: PlaceReports;
  private readonly probe = document.createElement('span');
  private readonly bar: ScrollProxy;
  private readonly barFrame: HTMLElement;
  private readonly marks = new FindMarks();
  private readonly observer = new ResizeObserver(() => this.layOut());
  private readonly scheme = matchMedia('(prefers-color-scheme: dark)');
  private readonly stopWatching: () => void;
  private margin = '';
  private resizing: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;
  private webgl: WebglAddon | undefined;
  private webglRetry: ReturnType<typeof setTimeout> | undefined;
  private webglStable: ReturnType<typeof setTimeout> | undefined;
  private webglRetries = 0;
  private size: string;
  private exited = false;
  private heading: Heading | undefined;
  private readonly cursorColor: CursorThemeColor;
  private readonly writes: TerminalWriteQueue;

  constructor(
    private readonly xterm: Xterm,
    private readonly element: HTMLElement,
    private readonly options: TerminalViewOptions,
  ) {
    this.probe.hidden = true;
    element.append(this.probe);
    this.terminal = new xterm.Terminal({
      allowProposedApi: true,
      scrollback: options.scrollback,
      minimumContrastRatio: options.minimumContrastRatio,
      smoothScrollDuration: glideOf(options.scrolling().smooth),
      ...cursorOptions(options.cursor),
      ...cellsOf(this.probe),
      theme: this.theme(),
      linkHandler: { activate: () => undefined },
      ...windowsPtyOptions(options.windowsPty),
    });
    this.writes = new TerminalWriteQueue((data, callback) =>
      this.terminal.write(data, callback),
    );
    this.terminal.loadAddon(new xterm.UnicodeGraphemesAddon());
    limitCounts(this.terminal);
    this.terminal.onWriteParsed(this.findAgain);
    this.terminal.onResize(this.findAgain);
    this.terminal.buffer.onBufferChange(this.findAgain);
    this.terminal.attachCustomKeyEventHandler((event) => this.key(event));
    this.terminal.onData((data) => this.typed(data));
    this.terminal.onBinary((data) => this.reported(data));
    this.terminal.onResize(() => this.resized());
    this.terminal.open(element);
    this.cursorColor = new CursorThemeColor(this.terminal);
    this.cursor = new PageCursor(this.terminal, options.cursor, this.restyle);
    if (this.cursorColor.available) {
      this.applyTheme();
    }
    this.place = new PlaceReports(this.terminal, {
      scrolled: (top) =>
        options.post({ type: 'scrolled', tab: options.tab, top }),
      selected: (selection) =>
        options.post({ type: 'selected', tab: options.tab, selection }),
    });
    element.addEventListener('wheel', this.wheel, {
      capture: true,
      passive: false,
    });
    element.addEventListener('paste', this.pasted, { capture: true });
    const { frame, element: bar } = proxyElements('vertical');
    this.barFrame = frame;
    frame.append(this.marks.element);
    element.after(frame);
    this.bar = scrollProxy(
      bar,
      'vertical',
      {
        onDrag: (share) => {
          this.heading = undefined;
          this.terminal.scrollToLine(
            lineAt(this.terminal.buffer.active, share),
          );
        },
        onLetGo: () => undefined,
        onStep: this.step,
      },
      () => element,
    );
    setWheeled(element, 'rows', this.wheel);
    this.terminal.onScroll(this.showBar);
    this.terminal.onWriteParsed(this.showBar);
    this.terminal.onResize(this.showBar);
    this.terminal.buffer.onBufferChange(this.showBar);
    this.showBar();
    this.loadWebgl(true);
    this.layOut();
    attachSeenProbe(element, 'seenScreen', () => seenScreen(this.terminal));
    this.size = this.sizeKey();
    this.observer.observe(element);
    this.scheme.addEventListener('change', this.followScheme);
    this.stopWatching = watchDevicePixels(this.refit);
    addEventListener('resize', this.snapToPixels);
    options.post({
      type: 'open',
      tab: options.tab,
      columns: this.terminal.cols,
      rows: this.terminal.rows,
    });
    if (!dialogHoldsFocus(element.ownerDocument)) {
      this.terminal.focus();
      this.cursor.draw();
    }
  }

  private readonly barShown = inNextFrame(() =>
    this.bar.show(
      scrolledBack(this.terminal.buffer.active, this.terminal.rows),
    ),
  );

  private readonly showBar = () => this.barShown.ask();

  private readonly step = (lines: number) => {
    const { viewportY, baseY } = this.terminal.buffer.active;
    const { by, heading } = stepped(
      this.heading,
      { shown: viewportY, last: baseY },
      lines,
      performance.now(),
      this.terminal.options.smoothScrollDuration ?? 0,
    );
    this.heading = heading;
    this.terminal.scrollLines(by);
  };

  private readonly pasted = (event: ClipboardEvent) => {
    const text = event.clipboardData?.getData('text/plain');
    if (text === undefined || text === '') {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.terminal.paste(withoutPasteMarks(text));
  };

  private readonly wheel = (event: WheelEvent) => {
    const lines = wheelLines(
      event,
      this.wheelScreen(),
      this.options.scrolling().wheelRows,
    );
    if (lines !== undefined) {
      event.preventDefault();
      this.step(lines);
    }
  };

  private wheelScreen(): WheelScreen {
    return {
      buffer: this.terminal.buffer.active.type,
      mouse: this.terminal.modes.mouseTrackingMode,
    };
  }

  zooms(event: WheelEvent): boolean {
    return wheelZooms(event, this.wheelScreen());
  }

  glide(smooth: boolean): void {
    this.terminal.options.smoothScrollDuration = glideOf(smooth);
  }

  receive(message: TerminalToWebview): void {
    const { tab, post } = this.options;
    switch (message.type) {
      case 'screen':
        if (message.tab === tab) {
          this.writes.reset();
          this.place.writing();
          this.terminal.reset();
          this.cursor.reset();
          this.applyTheme();
          this.writes.enqueue(`\x1b[?25h${message.data}`, () => {
            this.place.restore(message.top, message.selection);
          });
          this.exited = message.exited;
        }
        return;
      case 'output':
        if (message.tab === tab) {
          const chars = message.data.length;
          this.writes.enqueue(message.data, () => {
            post({ type: 'ack', tab, chars });
          });
        }
        return;
      case 'exited':
        if (message.tab === tab) {
          this.exited = true;
        }
        return;
      default:
        return;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.writes.dispose();
    clearTimeout(this.resizing);
    clearTimeout(this.webglRetry);
    this.webglRetry = undefined;
    clearTimeout(this.webglStable);
    this.webglStable = undefined;
    this.webgl = undefined;
    cancelAnimationFrame(this.refinding);
    clearTimeout(this.refindingLater);
    this.observer.disconnect();
    this.scheme.removeEventListener('change', this.followScheme);
    this.element.removeEventListener('wheel', this.wheel, { capture: true });
    this.element.removeEventListener('paste', this.pasted, { capture: true });
    this.stopWatching();
    removeEventListener('resize', this.snapToPixels);
    this.place.dispose();
    this.cursor.dispose();
    this.cursorColor.dispose();
    this.barShown.cancel();
    attachSeenProbe(this.element, 'seenScreen', undefined);
    this.terminal.dispose();
    this.bar.stop();
    setWheeled(this.element, 'rows', undefined);
    this.barFrame.remove();
    this.probe.remove();
  }

  private loadWebgl(initial: boolean): void {
    if (this.disposed) {
      return;
    }
    let webgl: WebglAddon;
    try {
      webgl = new this.xterm.WebglAddon();
    } catch {
      if (initial) {
        this.options.post({ type: 'noGpu' });
      } else {
        this.retryWebgl();
      }
      return;
    }
    this.webgl = webgl;
    webgl.onContextLoss(() => {
      if (this.disposed || this.webgl !== webgl) {
        return;
      }
      this.webgl = undefined;
      clearTimeout(this.webglStable);
      this.webglStable = undefined;
      try {
        webgl.dispose();
      } catch {}
      this.retryWebgl();
    });
    try {
      this.terminal.loadAddon(webgl);
    } catch {
      if (this.disposed || this.webgl !== webgl) {
        return;
      }
      this.webgl = undefined;
      try {
        webgl.dispose();
      } catch {}
      if (initial) {
        this.options.post({ type: 'noGpu' });
      } else {
        this.retryWebgl();
      }
      return;
    }
    if (!initial && this.webgl === webgl) {
      clearTimeout(this.webglStable);
      this.webglStable = setTimeout(() => {
        this.webglStable = undefined;
        this.webglRetries = 0;
      }, webglStableDelay);
    }
  }

  private retryWebgl(): void {
    if (this.disposed || this.webglRetry !== undefined) {
      return;
    }
    const delay = webglRecoveryDelays[this.webglRetries];
    if (delay === undefined) {
      this.options.post({ type: 'noGpu' });
      return;
    }
    this.webglRetries += 1;
    this.webglRetry = setTimeout(() => {
      this.webglRetry = undefined;
      this.loadWebgl(false);
    }, delay);
  }

  private key(event: KeyboardEvent): boolean {
    if (event.type !== 'keydown') {
      return true;
    }
    const key = terminalKey(event, this.terminal.hasSelection());
    if (key === 'find') {
      event.preventDefault();
      this.options.onFind(this.terminal.getSelection());
    }
    if (key === 'copy') {
      event.preventDefault();
      if (this.terminal.hasSelection()) {
        this.options.onCopy(this.terminal.getSelection());
        this.terminal.clearSelection();
      }
    }
    return key === 'shell';
  }

  private typed(data: string): void {
    const { tab, post } = this.options;
    if (this.exited) {
      if (data.includes('\r')) {
        this.exited = false;
        post({ type: 'restart', tab });
      }
      return;
    }
    for (const chunk of inputChunks(data)) {
      post({ type: 'input', tab, data: chunk });
    }
  }

  private reported(data: string): void {
    const { tab, post } = this.options;
    if (!this.exited) {
      for (const chunk of inputChunks(data)) {
        post({ type: 'inputBytes', tab, data: chunk });
      }
    }
  }

  private resized(): void {
    clearTimeout(this.resizing);
    this.resizing = setTimeout(() => {
      const size = this.sizeKey();
      if (size === this.size) {
        return;
      }
      this.size = size;
      this.options.post({
        type: 'resize',
        tab: this.options.tab,
        columns: this.terminal.cols,
        rows: this.terminal.rows,
      });
    }, resizeDelay);
  }

  private sizeKey(): string {
    return `${this.terminal.cols}x${this.terminal.rows}`;
  }

  private readonly followScheme = () => {
    this.applyTheme();
  };

  readonly refit = () => {
    this.terminal.options = cellsOf(this.probe);
    this.layOut();
  };

  private layOut(): void {
    this.snapToPixels();
    const { cols, rows } = this.terminal;
    const grid = gridWithin(
      this.element.getBoundingClientRect(),
      cellOf(this.probe),
      { columns: cols, rows },
      devicePixelRatio,
      this.options.zoomed() ? 0 : undefined,
    );
    const within = sizeWithin(grid.columns, grid.rows);
    if (
      within !== undefined &&
      (within.columns !== cols || within.rows !== rows)
    ) {
      resizeKeepingCursor(this.terminal, within.columns, within.rows);
    }
    this.cursor.draw();
    if (this.matches.length > 0 && !this.refindAsked()) {
      this.showMarks();
    }
  }

  private readonly snapToPixels = () => {
    const style = getComputedStyle(this.element);
    const margin = screenMarginAt(
      this.element.getBoundingClientRect(),
      { left: style.marginLeft, top: style.marginTop },
      devicePixelRatio,
    );
    if (margin !== this.margin) {
      this.margin = margin;
      this.element.style.margin = margin;
    }
  };

  private readonly restyle = () => {
    if (!this.cursorColor.sync(drawnByPage(this.cursor.style))) {
      this.terminal.options.theme = this.theme();
    }
  };

  find(query: string, options: SearchOptions, step: 0 | 1 | -1): void {
    if (query === '') {
      this.stopFinding();
      return;
    }
    const same =
      this.finding?.query === query &&
      JSON.stringify(this.finding.options) === JSON.stringify(options);
    this.finding = { query, options };
    if (!same || step === 0) {
      const buffer = this.terminal.buffer.active;
      this.matches = screenMatches(buffer, query, options);
      this.currentMatch = firstFrom(this.matches, buffer.viewportY, 0);
    } else if (this.matches.length > 0) {
      this.currentMatch =
        (this.currentMatch + step + this.matches.length) % this.matches.length;
    }
    this.highlight();
    this.reveal();
  }

  stopFinding(): void {
    this.finding = undefined;
    this.matches = [];
    this.currentMatch = 0;
    this.highlight();
  }

  focus(): void {
    this.terminal.focus();
    this.cursor.draw();
  }

  private readonly findAgain = () => {
    if (this.finding === undefined || this.refindAsked()) {
      return;
    }
    const wait = this.refindFrom - performance.now();
    if (wait <= 0) {
      this.refindInFrame();
      return;
    }
    this.refindingLater = setTimeout(() => {
      this.refindingLater = undefined;
      this.refindInFrame();
    }, wait);
  };

  private refindAsked(): boolean {
    return this.refinding !== 0 || this.refindingLater !== undefined;
  }

  private refindInFrame(): void {
    this.refinding = requestAnimationFrame(() => {
      this.refinding = 0;
      const { finding } = this;
      if (finding === undefined) {
        return;
      }
      const started = performance.now();
      const shown = this.matches[this.currentMatch]?.[0];
      const row = this.currentMarker?.line ?? shown?.row;
      const buffer = this.terminal.buffer.active;
      this.matches = screenMatches(buffer, finding.query, finding.options);
      this.currentMatch = firstFrom(
        this.matches,
        row ?? buffer.viewportY,
        row === -1 ? 0 : (shown?.column ?? 0),
      );
      this.highlight();
      const ended = performance.now();
      const took = ended - started;
      this.refindFrom = took < briefScan ? 0 : ended + took * restsPerScan;
    });
  }

  private reveal(): void {
    const row = this.matches[this.currentMatch]?.[0]?.row;
    const buffer = this.terminal.buffer.active;
    if (
      row !== undefined &&
      (row < buffer.viewportY || row >= buffer.viewportY + this.terminal.rows)
    ) {
      this.terminal.scrollToLine(
        Math.max(0, row - Math.floor(this.terminal.rows / 3)),
      );
    }
  }

  private highlight(): void {
    for (const highlight of this.highlights) {
      highlight.dispose();
    }
    this.highlights = [];
    this.markCurrent();
    const count = this.matches.length;
    this.options.onFound({
      current: this.currentMatch,
      matches: count,
      capped: count >= maxMatches,
    });
    this.showMarks();
    const colors = this.matchColors();
    if (count === 0 || colors === undefined) {
      return;
    }
    const buffer = this.terminal.buffer.active;
    const cursorLine = buffer.baseY + buffer.cursorY;
    const from = Math.max(0, this.currentMatch - highlightLimit / 2);
    this.matches.slice(from, from + highlightLimit).forEach((match, at) => {
      const current = from + at === this.currentMatch;
      for (const piece of match) {
        const marker = this.terminal.registerMarker(piece.row - cursorLine);
        if (marker === undefined) {
          continue;
        }
        this.highlights.push(marker);
        const decoration = this.terminal.registerDecoration({
          marker,
          x: piece.column,
          width: piece.width,
          backgroundColor: current ? colors.current : colors.background,
          foregroundColor: current
            ? colors.currentForeground
            : colors.foreground,
          layer: 'top',
        });
        if (decoration !== undefined) {
          this.highlights.push(decoration);
        }
      }
    });
  }

  private markCurrent(): void {
    this.currentMarker?.dispose();
    const row = this.matches[this.currentMatch]?.[0]?.row;
    const { baseY, cursorY } = this.terminal.buffer.active;
    this.currentMarker =
      row === undefined
        ? undefined
        : this.terminal.registerMarker(row - baseY - cursorY);
  }

  private showMarks(): void {
    const buffer = this.terminal.buffer.active;
    this.marks.show(
      this.matches,
      this.currentMatch,
      buffer.baseY + this.terminal.rows,
      this.terminal.rows,
    );
  }

  private matchColors():
    | {
        readonly background: string;
        readonly current: string;
        readonly foreground: string;
        readonly currentForeground: string;
      }
    | undefined {
    const computed = (color: string) => {
      this.probe.style.color = color;
      return getComputedStyle(this.probe).color;
    };
    const ground = parsedColor(computed('var(--color-terminal-background)'));
    const resolved = (color: string) => opaqueHexOf(computed(color), ground);
    const background = resolved('var(--color-search-match)');
    const current = resolved('var(--color-search-match-current)');
    const foreground = resolved('var(--color-search-match-foreground)');
    const currentForeground = resolved(
      'var(--color-search-match-current-foreground)',
    );
    return background === undefined ||
      current === undefined ||
      foreground === undefined ||
      currentForeground === undefined
      ? undefined
      : { background, current, foreground, currentForeground };
  }

  private applyTheme(): void {
    this.cursorColor.reset();
    if (!this.cursorColor.available) {
      this.terminal.options.theme = this.theme();
    } else {
      this.terminal.options.theme = this.baseTheme();
      if (drawnByPage(this.cursor?.style ?? this.options.cursor.style)) {
        this.cursorColor.sync(true);
      }
    }
    if (this.matches.length > 0) {
      this.highlight();
    }
  }

  private baseTheme() {
    return terminalTheme((color) => {
      this.probe.style.color = color;
      return getComputedStyle(this.probe).color;
    });
  }

  private theme() {
    const theme = this.baseTheme();
    return drawnByPage(this.cursor?.style ?? this.options.cursor.style)
      ? withHiddenCursor(theme)
      : theme;
  }
}
