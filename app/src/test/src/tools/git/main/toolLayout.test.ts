import * as assert from 'node:assert';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, suite, test } from 'vitest';
import { recordingLog, failOnErrorsLogged } from '../../../../helpers/stub';
import { attach, closeViews, withView } from '../../../../helpers/harness';

suite('Git tool layout with no tab open', () => {
  const noGit = path.join(os.tmpdir(), 'no-git');

  const { log, error: logged } = recordingLog();
  failOnErrorsLogged(logged);

  afterAll(closeViews);

  test('saves the layout and sends it when the page loads', async () => {
    await withView(
      log,
      [],
      async (view) => {
        await view.connection.receive({
          type: 'setColumnWidths',
          widths: [400, 250],
        });
        await view.connection.receive({ type: 'setShowAllFiles', show: true });
        await view.connection.receive({ type: 'ready' });
        const layout = view.page.last('layout');
        assert.deepStrictEqual(layout?.columnWidths, [400, 250]);
        assert.strictEqual(layout.showAllFiles, true);
      },
      true,
      undefined,
      noGit,
    );
  });

  test('saves no column widths but two widths of a column, as the page is not trusted', async () => {
    await withView(
      log,
      [],
      async (view) => {
        const widths = (sent: unknown) =>
          view.connection.receive(
            JSON.parse(
              JSON.stringify({ type: 'setColumnWidths', widths: sent }),
            ),
          );
        await widths([400, 250]);
        for (const sent of [
          [400],
          [400, 250, 100],
          ['wide', 250],
          [400, -1],
          [400, 1e9],
          'wide',
        ]) {
          await widths(sent);
        }
        assert.deepStrictEqual(
          view.settings.settings.tools.git.columnWidths,
          [400, 250],
        );
      },
      false,
      undefined,
      noGit,
    );
  });

  test('saves the merge setting with no tab open', async () => {
    await withView(
      log,
      [],
      async (own) => {
        await own.connection.receive({
          type: 'setCollapseMerges',
          collapse: false,
        });
        assert.strictEqual(
          own.settings.settings.tools.git.collapseMerges,
          false,
        );
      },
      false,
      undefined,
      noGit,
    );
  });

  test('syncs git view settings across open windows and when shared diff settings change externally', async () => {
    await withView(
      log,
      [],
      async (view) => {
        const second = attach(view.view, '2');
        await second.connection.receive({ type: 'ready' });
        second.page.sent.length = 0;

        await view.connection.receive({ type: 'setShowAllFiles', show: true });
        assert.strictEqual(second.page.last('layout')?.showAllFiles, true);

        view.page.sent.length = 0;
        second.page.sent.length = 0;
        await view.settings.setIn('diff', 'diffLayout', 'inline');
        assert.strictEqual(view.page.last('layout')?.diffLayout, 'inline');
        assert.strictEqual(second.page.last('layout')?.diffLayout, 'inline');
        second.connection.dispose();
      },
      true,
      undefined,
      noGit,
    );
  });
});
