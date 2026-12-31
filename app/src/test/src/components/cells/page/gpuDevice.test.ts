import * as assert from 'node:assert';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { suite, test } from 'vitest';
import { waitFor } from '../../../../helpers/fixtures';
import { gpuOf } from '../../../../../components/cells/page/gpuDevice';

interface FakeDevice {
  readonly lost: Promise<unknown>;
  readonly lose: () => void;
  readonly addEventListener?: (
    type: string,
    listener: (event: unknown) => void,
  ) => void;
  readonly emitUncaptured?: (message: string) => void;
}

function fakeDevice(): FakeDevice {
  const { promise, resolve } = Promise.withResolvers<unknown>();
  const listeners = new Map<string, ((event: unknown) => void)[]>();
  return {
    lost: promise,
    lose: () => resolve(undefined),
    addEventListener: (type, listener) => {
      const list = listeners.get(type) ?? [];
      list.push(listener);
      listeners.set(type, list);
    },
    emitUncaptured: (message) => {
      for (const listener of listeners.get('uncapturederror') ?? []) {
        listener({ error: { message } });
      }
    },
  };
}

const settled = () => new Promise((resolve) => setTimeout(resolve));

function collectGarbage(): void {
  setFlagsFromString('--expose-gc');
  const collect: unknown = runInNewContext('gc');
  if (typeof collect !== 'function') {
    throw new Error('No gc to collect the garbage with');
  }
  Reflect.apply(collect, undefined, []);
}

suite('GPU the cells are drawn with', () => {
  test('asks the page for a device once, however often it is asked for one, hands it out once it came and tells whoever watches, counting on', async () => {
    const device = fakeDevice();
    let asked = 0;
    const gpu = gpuOf<FakeDevice>({
      gpu: {
        requestAdapter: () => {
          asked++;
          return Promise.resolve({
            requestDevice: () => Promise.resolve(device),
          });
        },
      },
    });
    let told = 0;
    const unwatch = gpu.watch(() => told++);

    const before = [gpu.device(), gpu.device(), gpu.generation()];
    await settled();

    assert.deepStrictEqual(before, [undefined, undefined, 0]);
    assert.deepStrictEqual(
      [asked, gpu.device(), gpu.generation(), told, gpu.refused()],
      [1, device, 1, 1, false],
    );
    unwatch();
  });

  test('asks for a new device once the one it had is lost, handing none out between, as nothing else draws the text', async () => {
    const devices = [fakeDevice(), fakeDevice()];
    let asked = 0;
    const gpu = gpuOf<FakeDevice>({
      gpu: {
        requestAdapter: () =>
          Promise.resolve({
            requestDevice: () => Promise.resolve(devices[asked++]),
          }),
      },
    });
    gpu.device();
    await settled();
    const seen: unknown[] = [];
    gpu.watch(() => seen.push(gpu.device()));

    devices[0].lose();
    await settled();

    assert.deepStrictEqual(seen, [undefined, devices[1]]);
    assert.strictEqual(gpu.generation(), 3);
  });

  test('says the GPU is refused in a page without WebGPU, and once the page gives no adapter or fails to give a device, telling whoever watches, so the app can say at its start that it has none to draw with', async () => {
    const without = gpuOf<FakeDevice>({});
    const noAdapter = gpuOf<FakeDevice>({
      gpu: { requestAdapter: () => Promise.resolve(null) },
    });
    const failing = gpuOf<FakeDevice>({
      gpu: {
        requestAdapter: () =>
          Promise.resolve({
            requestDevice: () => Promise.reject(new Error('no device')),
          }),
      },
    });
    let told = 0;
    noAdapter.watch(() => told++);
    failing.watch(() => told++);

    const before = [noAdapter.refused(), failing.refused()];
    const devices = [without.device(), noAdapter.device(), failing.device()];
    await settled();

    assert.deepStrictEqual(before, [false, false]);
    assert.deepStrictEqual(devices, [undefined, undefined, undefined]);
    assert.deepStrictEqual(
      [without.refused(), noAdapter.refused(), failing.refused(), told],
      [true, true, true, 2],
    );
  });

  test('keeps every device it was given, a lost one too, as Chromium froze the page for good once the queue of a device let go was freed by the callback of the work last submitted to it, which took a lock the page already held to unregister it', async () => {
    const given: WeakRef<FakeDevice>[] = [];
    const losers: (() => void)[] = [];
    const gpu = gpuOf<FakeDevice>({
      gpu: {
        requestAdapter: () =>
          Promise.resolve({
            requestDevice: () => {
              const device = fakeDevice();
              given.push(new WeakRef(device));
              losers.push(device.lose);
              return Promise.resolve(device);
            },
          }),
      },
    });
    gpu.device();
    await settled();
    losers[0]?.();
    await settled();
    collectGarbage();
    await settled();
    collectGarbage();

    assert.deepStrictEqual(
      given.map((device) => device.deref() !== undefined),
      [true, true],
    );
  });

  test('reports uncaptured GPU errors and retries transient device-loss recovery with bounded backoff before refusing', async () => {
    const first = fakeDevice();
    const recovered = fakeDevice();
    let attempts = 0;
    const gpu = gpuOf<FakeDevice>(
      {
        gpu: {
          requestAdapter: () => {
            attempts += 1;
            if (attempts === 1) {
              return Promise.resolve({
                requestDevice: () => Promise.resolve(first),
              });
            }
            if (attempts <= 3) {
              return Promise.resolve(null);
            }
            return Promise.resolve({
              requestDevice: () => Promise.resolve(recovered),
            });
          },
        },
      },
      [1, 1, 1],
    );
    const reported: unknown[] = [];
    const had: unknown = Reflect.get(globalThis, 'reportError');
    Reflect.set(globalThis, 'reportError', (error: unknown) =>
      reported.push(error),
    );
    try {
      gpu.device();
      await settled();
      assert.strictEqual(gpu.device(), first);

      first.emitUncaptured?.('validation failed');
      assert.deepStrictEqual(
        reported.map((error) =>
          error instanceof Error ? error.message : error,
        ),
        ['validation failed'],
      );

      first.lose();
      await waitFor(() => gpu.device() === recovered, 'device recovered');
      assert.strictEqual(gpu.refused(), false);

      let doomedAttempts = 0;
      const doomedFirst = fakeDevice();
      const doomed = gpuOf<FakeDevice>(
        {
          gpu: {
            requestAdapter: () => {
              doomedAttempts += 1;
              return doomedAttempts === 1
                ? Promise.resolve({
                    requestDevice: () => Promise.resolve(doomedFirst),
                  })
                : Promise.resolve(null);
            },
          },
        },
        [1, 1],
      );
      let watched = 0;
      doomed.watch(() => {
        watched += 1;
      });
      doomed.device();
      await waitFor(
        () => doomed.device() === doomedFirst,
        'initial doomed device',
      );
      doomedFirst.lose();
      await waitFor(() => doomed.refused(), 'device refused after retries');
      assert.strictEqual(doomedAttempts, 4);
      assert.ok(watched >= 2);
    } finally {
      Reflect.set(globalThis, 'reportError', had);
    }
  });

  test('backs off and refuses when requestDevice repeatedly resolves with already-lost devices instead of spinning forever', async () => {
    let attempts = 0;
    const gpu = gpuOf<FakeDevice>(
      {
        gpu: {
          requestAdapter: () => {
            attempts += 1;
            if (attempts > 20) {
              return Promise.resolve(null);
            }
            const lost = fakeDevice();
            lost.lose();
            return Promise.resolve({
              requestDevice: () => Promise.resolve(lost),
            });
          },
        },
      },
      [1, 1],
    );
    gpu.device();
    await waitFor(
      () => gpu.refused(),
      'refused after repeated immediate device loss',
    );
    assert.strictEqual(attempts, 4);
    assert.strictEqual(gpu.device(), undefined);
  });
});
