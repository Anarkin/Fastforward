import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  holdWindowClose,
  nativeClosePrompt,
  type ConfirmingWindow,
  type NativeClosePrompt,
  type WindowCloseAsk,
} from '../../../boot/windowClose';
import { strings } from '../../../lib/shared/strings';

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function harness({
  asks = true,
  live = false,
  responsive = true,
  unsaved = ['/a.txt'],
  saved = true,
}: {
  readonly asks?: boolean;
  readonly live?: boolean;
  readonly responsive?: boolean;
  readonly unsaved?: readonly string[];
  readonly saved?: boolean;
} = {}) {
  const events: string[] = [];
  const prompts: NativeClosePrompt[] = [];
  let open = true;
  const window: ConfirmingWindow = {
    id: '2',
    closing: false,
    responsive,
    confirming: false,
    isOpen: () => open,
    show: () => events.push('show'),
    close: () => {
      open = false;
      events.push('close');
    },
  };
  const asking: WindowCloseAsk = {
    asksBeforeClosing: () => asks,
    askToCloseWindow: () => {
      events.push('askPage');
      return live;
    },
    unsavedInWindow: () => unsaved,
    saveWindow: () => {
      events.push('saveWindow');
      return Promise.resolve(saved);
    },
    quitWaits: () => {
      events.push('quitWaits');
      return Promise.resolve();
    },
  };
  return {
    window,
    asking,
    events,
    prompts,
    markClosed: () => {
      open = false;
    },
  };
}

suite('Closing a window without a live page', () => {
  test('lets close proceed when nothing asks or closing was already confirmed, and delegates to the page when live and responsive', () => {
    const clean = harness({ asks: false });
    assert.strictEqual(
      holdWindowClose(clean.window, clean.asking, () => Promise.resolve(0)),
      false,
    );
    assert.strictEqual(
      holdWindowClose(clean.window, undefined, () => Promise.resolve(0)),
      false,
    );
    assert.deepStrictEqual(clean.events, []);

    const alreadyClosing = harness();
    assert.strictEqual(
      holdWindowClose(
        { ...alreadyClosing.window, closing: true },
        alreadyClosing.asking,
        () => Promise.resolve(0),
      ),
      false,
    );
    assert.deepStrictEqual(alreadyClosing.events, []);

    const live = harness({ live: true, responsive: true });
    assert.strictEqual(
      holdWindowClose(live.window, live.asking, () => Promise.resolve(0)),
      true,
    );
    assert.deepStrictEqual(live.events, ['show', 'askPage']);
  });

  test('holds closing a disconnected window with unsaved files behind a native prompt, honoring Save All, Don’t Save, and Cancel', async () => {
    const cancel = harness({ unsaved: ['/a.txt', '/b.canvas'] });
    assert.strictEqual(
      holdWindowClose(cancel.window, cancel.asking, (options) => {
        cancel.prompts.push(options);
        return Promise.resolve(options.cancelId);
      }),
      true,
    );
    await flush();
    assert.deepStrictEqual(cancel.prompts, [
      {
        title: strings.confirm.closeWindowTitle,
        message: strings.confirm.saveTitle,
        detail: '/a.txt\n/b.canvas',
        choices: [
          strings.confirm.saveAll,
          strings.confirm.dontSave,
          strings.confirm.cancel,
        ],
        defaultId: 0,
        cancelId: 2,
      },
    ]);
    assert.deepStrictEqual(cancel.events, ['show', 'askPage']);
    assert.strictEqual(cancel.window.confirming, false);

    const saveFails = harness({ saved: false });
    assert.strictEqual(
      holdWindowClose(saveFails.window, saveFails.asking, () =>
        Promise.resolve(0),
      ),
      true,
    );
    await flush();
    assert.deepStrictEqual(saveFails.events, ['show', 'askPage', 'saveWindow']);

    const saveOk = harness({ saved: true });
    assert.strictEqual(
      holdWindowClose(saveOk.window, saveOk.asking, () => Promise.resolve(0)),
      true,
    );
    await flush();
    assert.deepStrictEqual(saveOk.events, [
      'show',
      'askPage',
      'saveWindow',
      'quitWaits',
      'close',
    ]);

    const discard = harness();
    assert.strictEqual(
      holdWindowClose(discard.window, discard.asking, () => Promise.resolve(1)),
      true,
    );
    await flush();
    assert.deepStrictEqual(discard.events, [
      'show',
      'askPage',
      'quitWaits',
      'close',
    ]);
  });

  test('skips asking a hung page, prompts Close/Cancel when only terminals confirm, avoids duplicate prompts, and ignores resolution after window close', async () => {
    const hung = harness({ live: true, responsive: false, unsaved: [] });
    const pending = Promise.withResolvers<number>();
    let asked = 0;
    const prompt = (options: NativeClosePrompt) => {
      asked += 1;
      hung.prompts.push(options);
      return pending.promise;
    };
    assert.strictEqual(holdWindowClose(hung.window, hung.asking, prompt), true);
    assert.strictEqual(holdWindowClose(hung.window, hung.asking, prompt), true);
    assert.strictEqual(asked, 1);
    assert.deepStrictEqual(hung.events, ['show', 'show']);
    assert.deepStrictEqual(hung.prompts, [nativeClosePrompt([]).prompt]);

    hung.markClosed();
    pending.resolve(0);
    await flush();
    assert.deepStrictEqual(hung.events, ['show', 'show']);
    assert.strictEqual(hung.window.confirming, false);
  });

  test('does not open an in-page dialog or close underneath an active native prompt even if the window recovers or becomes clean, resets confirming on prompt rejection, and stops closing if window closes during saveWindow', async () => {
    let asks = true;
    let responsive = false;
    let open = true;
    const events: string[] = [];
    const pending = Promise.withResolvers<number>();
    const window: ConfirmingWindow = {
      id: '2',
      closing: false,
      get responsive() {
        return responsive;
      },
      confirming: false,
      isOpen: () => open,
      show: () => events.push('show'),
      close: () => {
        open = false;
        events.push('close');
      },
    };
    const asking: WindowCloseAsk = {
      asksBeforeClosing: () => asks,
      askToCloseWindow: () => {
        events.push('askPage');
        return true;
      },
      unsavedInWindow: () => ['/a.txt'],
      saveWindow: () => {
        events.push('saveWindow');
        open = false;
        return Promise.resolve(true);
      },
      quitWaits: () => {
        events.push('quitWaits');
        return Promise.resolve();
      },
    };

    assert.strictEqual(
      holdWindowClose(window, asking, () => pending.promise),
      true,
    );
    responsive = true;
    assert.strictEqual(
      holdWindowClose(window, asking, () => Promise.resolve(0)),
      true,
    );
    asks = false;
    assert.strictEqual(
      holdWindowClose(window, asking, () => Promise.resolve(0)),
      true,
    );
    assert.deepStrictEqual(events, ['show', 'show', 'show']);

    pending.resolve(0);
    await flush();
    assert.deepStrictEqual(events, ['show', 'show', 'show', 'saveWindow']);
    assert.strictEqual(window.confirming, false);

    const rejected = harness();
    assert.strictEqual(
      holdWindowClose(rejected.window, rejected.asking, () =>
        Promise.reject(new Error('dialog failed')),
      ),
      true,
    );
    await flush();
    assert.strictEqual(rejected.window.confirming, false);
  });

  test('passes dynamic isLast state to quitWaits when closing via the native prompt', async () => {
    let lastWindow = false;
    const quitWaitsArgs: boolean[] = [];
    const pending = Promise.withResolvers<number>();
    const openWindow = harness({ live: false, unsaved: [] });
    const dynamicWindow: ConfirmingWindow = {
      ...openWindow.window,
      isLast: () => lastWindow,
    };
    const asking: WindowCloseAsk = {
      ...openWindow.asking,
      quitWaits: (ends) => {
        quitWaitsArgs.push(ends);
        return Promise.resolve();
      },
    };
    assert.strictEqual(
      holdWindowClose(dynamicWindow, asking, () => pending.promise),
      true,
    );
    lastWindow = true;
    pending.resolve(0);
    await flush();
    assert.deepStrictEqual(quitWaitsArgs, [true]);

    const closedDuringSave = harness({ live: false, unsaved: ['/a.txt'] });
    const closedArgs: boolean[] = [];
    const closingAsk: WindowCloseAsk = {
      ...closedDuringSave.asking,
      saveWindow: () => {
        closedDuringSave.markClosed();
        return Promise.resolve(true);
      },
      quitWaits: (ends) => {
        closedArgs.push(ends);
        return Promise.resolve();
      },
    };
    assert.strictEqual(
      holdWindowClose(
        { ...closedDuringSave.window, isLast: () => true },
        closingAsk,
        () => Promise.resolve(0),
      ),
      true,
    );
    await flush();
    assert.deepStrictEqual(closedArgs, []);
  });
});
