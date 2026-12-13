import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { PacedReads } from '../../../../../tools/viewer/main/pacedReads';
import { waitFor } from '../../../../helpers/fixtures';

const after = (milliseconds: number) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

suite('Reads of a file that keeps changing', () => {
  test('rests after each read as long as the last one asks for, as following a large log kept the main process busy, and reads the last change too', async () => {
    let reads = 0;
    const paced = new PacedReads(() => {
      reads += 1;
      return Promise.resolve(150);
    });
    await paced.now();
    assert.strictEqual(reads, 1);
    const ends = performance.now() + 400;
    while (performance.now() < ends) {
      paced.changed();
      await after(5);
    }
    assert.ok(reads >= 2 && reads <= 4, String(reads));
    const before = reads;
    paced.changed();
    await waitFor(() => reads > before, 'the last change');
    await after(200);
    assert.strictEqual(reads, before + 1);
    paced.stop();
  });

  test('reads at once on F2 though it rests, and never two at a time', async () => {
    const gates: PromiseWithResolvers<number>[] = [];
    const paced = new PacedReads(() => {
      const gate = Promise.withResolvers<number>();
      gates.push(gate);
      return gate.promise;
    });
    const first = paced.now();
    paced.changed();
    void paced.now();
    paced.changed();
    assert.strictEqual(gates.length, 1);
    gates[0]?.resolve(60_000);
    await first;
    await after(0);
    assert.strictEqual(gates.length, 2);
    gates[1]?.resolve(60_000);
    await after(10);
    paced.changed();
    await after(10);
    assert.strictEqual(gates.length, 2);
    void paced.now();
    assert.strictEqual(gates.length, 3);
    paced.stop();
    gates[2]?.resolve(0);
    paced.changed();
    await after(10);
    assert.strictEqual(gates.length, 3);
  });

  test('goes on after a read that failed', async () => {
    let reads = 0;
    const paced = new PacedReads(() => {
      reads += 1;
      return reads === 1
        ? Promise.reject(new Error('locked'))
        : Promise.resolve(0);
    });
    await paced.now();
    paced.changed();
    assert.strictEqual(reads, 2);
    paced.stop();
  });
});
