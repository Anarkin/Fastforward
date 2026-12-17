import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import {
  AnnotationEditorType,
  AnnotationMode,
  InvalidPDFException,
  PasswordException,
} from 'pdfjs-dist';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import { strings } from '../../../../../lib/shared/strings';
import {
  pdfFailure,
  showPdf,
} from '../../../../../tools/viewer/page/pdfDocument';

interface Ranges {
  requestDataRange(begin: number, end: number): void;
  abort(): void;
}

interface Task {
  readonly ranges: Ranges;
  readonly options: Readonly<Record<string, unknown>>;
  readonly opened: PromiseWithResolvers<unknown>;
  destroyed: number;
  destroyError?: Error;
}

interface MockViewer {
  readonly options: Readonly<Record<string, unknown>>;
  currentScaleValue: string;
  updated: number;
}

const pdfjs = vi.hoisted(
  (): {
    tasks: Task[];
    viewers: Readonly<Record<string, unknown>>[];
    viewerInstances: MockViewer[];
    listeners: Map<string, ((event: unknown) => void)[]>;
    received: (readonly [number, number])[];
    given: unknown[];
  } => ({
    tasks: [],
    viewers: [],
    viewerInstances: [],
    listeners: new Map(),
    received: [],
    given: [],
  }),
);

vi.mock('pdfjs-dist', () => ({
  AnnotationEditorType: { DISABLE: -1, NONE: 0 },
  AnnotationMode: { DISABLE: 0, ENABLE: 1, ENABLE_FORMS: 2 },
  GlobalWorkerOptions: { workerSrc: '' },
  InvalidPDFException: class extends Error {},
  PasswordException: class extends Error {},
  PDFDataRangeTransport: class {
    onDataRange(begin: number, chunk: Uint8Array) {
      pdfjs.received.push([begin, chunk.length]);
    }
    abort() {}
  },
  getDocument: (options: { readonly range: Ranges }) => {
    const opened = Promise.withResolvers<unknown>();
    const task: Task = {
      ranges: options.range,
      options,
      opened,
      destroyed: 0,
    };
    pdfjs.tasks.push(task);
    return {
      promise: opened.promise,
      destroy: () => {
        task.destroyed++;
        return task.destroyError === undefined
          ? Promise.resolve()
          : Promise.reject(task.destroyError);
      },
    };
  },
}));

vi.mock('pdfjs-dist/web/pdf_viewer.mjs', () => ({
  EventBus: class {
    on(name: string, listener: (event: unknown) => void) {
      const list = pdfjs.listeners.get(name) ?? [];
      list.push(listener);
      pdfjs.listeners.set(name, list);
    }
    dispatch(name: string, event: unknown) {
      for (const listener of pdfjs.listeners.get(name) ?? []) {
        listener(event);
      }
    }
  },
  FindState: { PENDING: 3 },
  PDFFindController: class {
    reset() {}
  },
  PDFLinkService: class {
    setViewer() {}
    setDocument() {}
  },
  PDFViewer: class {
    currentScaleValue = '';
    updated = 0;
    readonly options: Readonly<Record<string, unknown>>;
    constructor(options: Readonly<Record<string, unknown>>) {
      this.options = options;
      pdfjs.viewers.push(options);
      pdfjs.viewerInstances.push(this);
    }
    cleanup() {}
    setDocument(pdf: unknown) {
      pdfjs.given.push(pdf);
    }
    update() {
      this.updated += 1;
    }
  },
}));

const container = () =>
  new JSDOM('<!doctype html>').window.document.createElement('div');

function opening(signal = new AbortController().signal) {
  const failures: unknown[] = [];
  const shown = showPdf(
    container(),
    'viewed?file=book.pdf',
    10,
    {
      placeOf: () => Promise.resolve(undefined),
      onPlace: () => undefined,
      zoomOf: () => undefined,
      onZoom: () => undefined,
      onFound: () => undefined,
      onFailure: (error) => failures.push(error),
    },
    signal,
  );
  return { shown, failures };
}

function answering(answer: () => Promise<Response>) {
  vi.stubGlobal('fetch', answer);
}

const lastTask = () => {
  const task = pdfjs.tasks.at(-1);
  assert.ok(task);
  return task;
};

function openedPdf() {
  const firstPage = Promise.withResolvers<unknown>();
  const asked: number[] = [];
  const pdf = {
    fingerprints: ['book'],
    numPages: 3,
    getPage: (page: number) => {
      asked.push(page);
      return firstPage.promise;
    },
  };
  return { pdf, firstPage, asked };
}

suite('PDF documents', () => {
  beforeEach(() => {
    pdfjs.tasks.length = 0;
    pdfjs.viewers.length = 0;
    pdfjs.viewerInstances.length = 0;
    pdfjs.listeners.clear();
    pdfjs.received.length = 0;
    pdfjs.given.length = 0;
    vi.stubGlobal('document', { baseURI: 'app://sample/' });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('starts nothing for a PDF given up on before PDF.js had loaded, as its worker and the observers of its viewer were left running for good', async () => {
    const { shown } = opening(AbortSignal.abort());

    assert.strictEqual(await shown, undefined);
    assert.strictEqual(pdfjs.tasks.length, 0);
    assert.strictEqual(pdfjs.viewers.length, 0);
  });

  test('gives a PDF to its viewer only once its first page came, and never once closed before, as the viewer of PDF.js, cleared as a PDF is closed, failed on a promise nothing handles as the page came after, which the app logged as an error', async () => {
    const leaving = new AbortController();
    const { shown } = opening(leaving.signal);
    const { pdf, firstPage, asked } = openedPdf();
    lastTask().opened.resolve(pdf);
    await vi.waitFor(() => assert.deepStrictEqual(asked, [1]));
    assert.deepStrictEqual(pdfjs.given, []);

    leaving.abort();
    firstPage.reject(new Error('Transport destroyed'));
    assert.strictEqual(await shown, undefined);
    assert.deepStrictEqual(pdfjs.given, [null]);
    assert.strictEqual(lastTask().destroyed, 1);
  });

  test('ends opening a PDF closed before its first page came, though the page never comes', async () => {
    const leaving = new AbortController();
    const { shown } = opening(leaving.signal);
    const { pdf, asked } = openedPdf();
    lastTask().opened.resolve(pdf);
    await vi.waitFor(() => assert.deepStrictEqual(asked, [1]));

    leaving.abort();
    assert.strictEqual(await shown, undefined);
    assert.strictEqual(lastTask().destroyed, 1);
  });

  test('gives a PDF to its viewer once its first page came, or could not be read, which the viewer handles while it has the PDF', async () => {
    for (const settle of [
      (page: PromiseWithResolvers<unknown>) => page.resolve({}),
      (page: PromiseWithResolvers<unknown>) =>
        page.reject(new Error('a broken page')),
    ]) {
      pdfjs.given.length = 0;
      const { shown, failures } = opening();
      const { pdf, firstPage } = openedPdf();
      lastTask().opened.resolve(pdf);
      settle(firstPage);
      assert.strictEqual((await shown)?.fingerprint, 'book');
      assert.deepStrictEqual(pdfjs.given, [pdf]);
      assert.deepStrictEqual(failures, []);
    }
  });

  test('runs no scripts, forms, XFA or editors of a PDF, drawing only its annotations, as a PDF comes from outside the app', async () => {
    void opening().shown;

    await vi.waitFor(() => assert.strictEqual(pdfjs.viewers.length, 1));
    const [viewer] = pdfjs.viewers;
    assert.deepStrictEqual(
      {
        annotationMode: viewer?.annotationMode,
        annotationEditorMode: viewer?.annotationEditorMode,
        scriptingManager: viewer?.scriptingManager,
        enableXfa: lastTask().options.enableXfa,
      },
      {
        annotationMode: AnnotationMode.ENABLE,
        annotationEditorMode: AnnotationEditorType.DISABLE,
        scriptingManager: undefined,
        enableXfa: false,
      },
    );
  });

  test('hands PDF.js a range of the file read whole through a custom PDFDataRangeTransport, since PDF.js only issues range requests automatically over HTTP', async () => {
    answering(() =>
      Promise.resolve(new Response(new Uint8Array(4), { status: 206 })),
    );
    const { failures } = opening();

    lastTask().ranges.requestDataRange(2, 6);

    await vi.waitFor(() => assert.deepStrictEqual(pdfjs.received, [[2, 4]]));
    assert.deepStrictEqual(failures, []);
    assert.strictEqual(lastTask().destroyed, 0);
  });

  for (const [what, answer] of [
    ['missing', () => Promise.resolve(new Response(null, { status: 404 }))],
    [
      'past its end',
      () => Promise.resolve(new Response(null, { status: 416 })),
    ],
    [
      'shorter than asked',
      () => Promise.resolve(new Response(new Uint8Array(2), { status: 206 })),
    ],
    ['not served', () => Promise.reject(new TypeError('Failed to fetch'))],
  ] as const) {
    test(`says the PDF could not be shown once a range of it read is ${what}, closing it, as PDF.js went on waiting for the range without a word`, async () => {
      answering(answer);
      const { shown, failures } = opening();

      lastTask().ranges.requestDataRange(0, 4);

      assert.strictEqual(await shown, undefined);
      assert.strictEqual(failures.length, 1);
      assert.strictEqual(lastTask().destroyed, 1);
      assert.deepStrictEqual(pdfjs.received, []);
      if (what !== 'not served') {
        assert.strictEqual(
          pdfFailure(failures[0]),
          strings.pdf.couldNotOpen(strings.pdf.partUnread),
        );
      }
    });
  }

  test('says the PDF could not be shown once a range of a PDF shown fails, telling it once however many fail', async () => {
    answering(() => Promise.resolve(new Response(null, { status: 404 })));
    const { shown, failures } = opening();
    const { pdf, firstPage } = openedPdf();
    firstPage.resolve({});
    lastTask().opened.resolve(pdf);
    assert.strictEqual((await shown)?.fingerprint, 'book');

    lastTask().ranges.requestDataRange(0, 4);
    lastTask().ranges.requestDataRange(4, 8);

    await vi.waitFor(() => assert.strictEqual(failures.length, 1));
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.strictEqual(failures.length, 1);
    assert.strictEqual(lastTask().destroyed, 1);
  });

  test('tells nothing of the ranges called off once the PDF is given up on', async () => {
    const leaving = new AbortController();
    answering(() =>
      Promise.reject(new DOMException('The operation was aborted.')),
    );
    const { shown, failures } = opening(leaving.signal);

    leaving.abort();
    lastTask().ranges.requestDataRange(0, 4);

    assert.strictEqual(await shown, undefined);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepStrictEqual(failures, []);
    assert.strictEqual(lastTask().destroyed, 1);
  });

  test('ignores a range fetch that finishes after abort and catches destroy and post-close rejections', async () => {
    const leaving = new AbortController();
    const pending = Promise.withResolvers<Response>();
    answering(() => pending.promise);
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);
    try {
      const { shown, failures } = opening(leaving.signal);
      const task = lastTask();
      task.destroyError = new Error('destroy failed');
      task.ranges.requestDataRange(0, 4);

      leaving.abort();
      task.opened.reject(new Error('Worker was destroyed'));
      pending.resolve(new Response(new Uint8Array(4), { status: 206 }));

      assert.strictEqual(await shown, undefined);
      await new Promise((resolve) => setTimeout(resolve, 20));
      assert.deepStrictEqual(pdfjs.received, []);
      assert.deepStrictEqual(failures, []);
      assert.deepStrictEqual(unhandled, []);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  test('destroys task and aborts internal viewer signal when getDocument rejects with PasswordException or InvalidPDFException', async () => {
    for (const error of [
      new PasswordException('needs password', 1),
      new InvalidPDFException('corrupt'),
    ]) {
      pdfjs.tasks.length = 0;
      pdfjs.viewers.length = 0;
      const { shown } = opening();
      const task = lastTask();
      const viewerSignal = pdfjs.viewers[0]?.abortSignal;
      assert.ok(viewerSignal instanceof AbortSignal);
      assert.strictEqual(viewerSignal.aborted, false);

      task.opened.reject(error);
      await assert.rejects(shown, (caught) => caught === error);
      assert.strictEqual(task.destroyed, 1);
      assert.strictEqual(viewerSignal.aborted, true);
    }
  });

  test('aborts internal viewer signal and concurrent in-flight range fetches on mid-session range failure', async () => {
    const signals: AbortSignal[] = [];
    const second = Promise.withResolvers<Response>();
    let calls = 0;
    vi.stubGlobal(
      'fetch',
      (_url: string, init?: { readonly signal?: AbortSignal }) => {
        if (init?.signal !== undefined) {
          signals.push(init.signal);
        }
        calls += 1;
        return calls === 1
          ? Promise.resolve(new Response(null, { status: 404 }))
          : second.promise;
      },
    );
    const { shown, failures } = opening();
    const { pdf, firstPage } = openedPdf();
    firstPage.resolve({});
    lastTask().opened.resolve(pdf);
    assert.strictEqual((await shown)?.fingerprint, 'book');

    const viewerSignal = pdfjs.viewers[0]?.abortSignal;
    assert.ok(viewerSignal instanceof AbortSignal);
    assert.strictEqual(viewerSignal.aborted, false);

    lastTask().ranges.requestDataRange(0, 4);
    lastTask().ranges.requestDataRange(4, 8);
    await vi.waitFor(() => assert.strictEqual(failures.length, 1));
    assert.strictEqual(viewerSignal.aborted, true);
    assert.strictEqual(signals[1]?.aborted, true);

    second.resolve(new Response(new Uint8Array(4), { status: 206 }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepStrictEqual(pdfjs.received, []);
  });

  test('refits auto zoom and calls viewer.update on container resize and disconnects ResizeObserver on close', async () => {
    const dom = new JSDOM('<!doctype html><div></div>');
    try {
      const observers: { callback: () => void; disconnected: boolean }[] = [];
      class MockResizeObserver {
        readonly record: { callback: () => void; disconnected: boolean };
        constructor(callback: () => void) {
          this.record = { callback, disconnected: false };
          observers.push(this.record);
        }
        observe(): void {}
        disconnect(): void {
          this.record.disconnected = true;
        }
      }
      Object.defineProperty(dom.window, 'ResizeObserver', {
        value: MockResizeObserver,
        configurable: true,
      });
      const div = dom.window.document.querySelector('div');
      assert.ok(div !== null);
      let width = 800;
      let height = 600;
      Object.defineProperty(div, 'clientWidth', {
        configurable: true,
        get: () => width,
      });
      Object.defineProperty(div, 'clientHeight', {
        configurable: true,
        get: () => height,
      });
      let fitted = true;
      const shownPromise = showPdf(
        div,
        'viewed?file=book.pdf',
        10,
        {
          placeOf: () => Promise.resolve(undefined),
          onPlace: () => undefined,
          zoomOf: () => ({ scale: 1, fitted }),
          onZoom: () => undefined,
          onFound: () => undefined,
          onFailure: () => undefined,
        },
        new AbortController().signal,
      );
      const { pdf, firstPage } = openedPdf();
      firstPage.resolve({});
      lastTask().opened.resolve(pdf);
      const shown = await shownPromise;
      assert.ok(shown !== undefined);
      const viewerInstance = pdfjs.viewerInstances.at(-1);
      assert.ok(viewerInstance !== undefined);
      for (const listener of pdfjs.listeners.get('pagesinit') ?? []) {
        listener({});
      }
      viewerInstance.currentScaleValue = '';
      viewerInstance.updated = 0;

      width = 500;
      for (const item of observers) {
        item.callback();
      }
      assert.strictEqual(viewerInstance.currentScaleValue, 'auto');
      assert.strictEqual(viewerInstance.updated, 1);

      viewerInstance.currentScaleValue = '';
      height = 400;
      for (const item of observers) {
        item.callback();
      }
      assert.strictEqual(viewerInstance.currentScaleValue, 'auto');
      assert.strictEqual(viewerInstance.updated, 2);

      fitted = false;
      viewerInstance.currentScaleValue = '1.5';
      width = 1000;
      for (const item of observers) {
        item.callback();
      }
      assert.strictEqual(viewerInstance.currentScaleValue, '1.5');
      assert.strictEqual(viewerInstance.updated, 3);

      shown.close();
      assert.ok(observers.length > 0 && observers.every((o) => o.disconnected));
    } finally {
      dom.window.close();
    }
  });
});
