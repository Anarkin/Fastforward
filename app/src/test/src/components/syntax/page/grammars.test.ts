import * as assert from 'node:assert';
import { bundledLanguagesInfo } from 'shiki/langs';
import { suite, test, vi } from 'vitest';
import * as grammarsModule from '../../../../../components/syntax/page/grammars';
import { policyOfPage } from '../../../../helpers/pageSources';
import { assertNotLoaded } from './fixtures';

suite('Syntax', () => {
  test('may run the Oniguruma engine by the page policy, as it is WebAssembly, which the tests run without the policy', () => {
    assert.ok(policyOfPage().get('script-src')?.includes("'wasm-unsafe-eval'"));
  });

  test('deduplicates concurrent loadLanguages calls for the same language', async () => {
    await assertNotLoaded('ini');
    await grammarsModule.makeHighlighter();
    const info = bundledLanguagesInfo.find((each) => each.id === 'ini');
    assert.ok(info !== undefined);
    const before = grammarsModule.grammars;
    const importSpy = vi.spyOn(info, 'import');
    try {
      await Promise.all([
        grammarsModule.loadLanguages(['ini']),
        grammarsModule.loadLanguages(['ini']),
      ]);
      assert.strictEqual(importSpy.mock.calls.length, 1);
      assert.strictEqual(grammarsModule.grammars, before + 1);
    } finally {
      importSpy.mockRestore();
    }
  });

  test('invalidates already-loaded embedders even when a newly loaded language module re-exports that embedder', async () => {
    await assertNotLoaded('fsharp');
    await grammarsModule.loadLanguages(['markdown']);
    const before = grammarsModule.generationOf('markdown');
    await grammarsModule.loadLanguages(['fsharp']);
    assert.strictEqual(grammarsModule.generationOf('markdown'), before + 1);
  });
});
