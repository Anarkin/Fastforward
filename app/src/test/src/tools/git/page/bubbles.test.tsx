import * as assert from 'node:assert';
import { renderToStaticMarkup as markupOf } from 'react-dom/server';
import { suite, test } from 'vitest';
import {
  BubbleReplica,
  CommitBubble,
  HeadBubble,
  RefBubble,
  StashBubble,
} from '../../../../../tools/git/page/bubbles';
import { lookOf } from '../../../../../tools/git/page/bubbleLooks';
import type { MenuEvent } from '../../../../../tools/git/page/menus';
import { GitStore } from '../../../../../tools/git/page/store';
import { createShellStore, ShellStore } from '../../../../../shell/page/store';
import { strings } from '../../../../../lib/shared/strings';
import type {
  RefInfo,
  Tracking,
} from '../../../../../tools/git/shared/protocol';
import {
  gitStore,
  type ShownGit,
  withStores,
} from '../../../../helpers/componentFixtures';
import { noop } from '../../../../helpers/fixtures';
import { classesOf, tagWith } from '../../../../helpers/markup';

const renderToStaticMarkup = (node: React.ReactNode) =>
  markupOf(withStores(node));

function shownIn(shown: ShownGit, node: React.ReactNode): string {
  return renderToStaticMarkup(
    <GitStore value={gitStore(shown)}>{node}</GitStore>,
  );
}

function onMain(node: React.ReactNode): string {
  return shownIn({ head: 'main' }, node);
}

function countsWith(
  name: string,
  tracking: Tracking | undefined,
  shown: ShownGit = { head: 'main' },
): string {
  return shownIn(
    shown,
    <RefBubble info={{ kind: 'branch', name }} tracking={tracking} counts />,
  );
}

suite('Bubbles', () => {
  test('marks a commit bubble apart from the commit rows', () => {
    const html = renderToStaticMarkup(<CommitBubble hash={'a'.repeat(40)} />);
    const classes = classesOf(tagWith(html, '', 'badge'));
    assert.ok(classes.has('hash'));
    assert.ok(!classes.has('commit'));
  });

  test('marks only the branch checked out, and a ref gone missing', () => {
    const html = onMain(
      <>
        <RefBubble info={{ kind: 'branch', name: 'main' }} />
        <RefBubble info={{ kind: 'tag', name: 'main' }} />
        <RefBubble info={{ kind: 'branch', name: 'gone' }} missing />
        <CommitBubble hash={'b'.repeat(40)} />
      </>,
    );
    assert.match(
      tagWith(html, '', 'badge', 'branch', 'checked-out'),
      /data-tip="main, checked out"/,
    );
    assert.ok(!classesOf(tagWith(html, '', 'badge', 'tag')).has('checked-out'));
    tagWith(
      html,
      'data-tip="gone doesn&#x27;t exist anymore"',
      'badge',
      'missing',
    );
    assert.match(
      html,
      new RegExp(
        `data-tip="Commit ${'b'.repeat(40)}" data-tip-said="[^"]*&quot;name&quot;:&quot;${'b'.repeat(40)}&quot;[^"]*">bbbbbbb</span>`,
      ),
    );
  });

  test('shows behind and ahead counts on tracked local branches without buttons, and none when level, unpublished, gone, or on non-branch refs', () => {
    const behind = countsWith('main', {
      upstream: 'origin/main',
      ahead: 0,
      behind: 2,
    });
    const bubble = tagWith(behind, '', 'badge', 'checked-out', 'with-counts');
    assert.match(bubble, /data-tip="main, checked out"/);
    assert.match(
      behind,
      /^<span[^>]*><span class="bubble-name">main<\/span><span class="bubble-counts"><span class="bubble-stat pull "><svg.*?<\/svg><span class="bubble-count">2<\/span><\/span><\/span><\/span>$/,
    );
    assert.doesNotMatch(behind, /<button/);

    const ahead = countsWith('main', {
      upstream: 'origin/main',
      ahead: 1,
      behind: 0,
    });
    assert.match(
      ahead,
      /<span class="bubble-stat push "><svg.*?<\/svg><span class="bubble-count">1<\/span><\/span>/,
    );
    assert.doesNotMatch(ahead, /bubble-stat pull/);

    for (const [name, shown] of [
      ['main', { head: 'main' }],
      ['side', { head: 'main' }],
      ['side', { head: 'main', elsewhere: ['side'] }],
    ] as const) {
      const diverged = countsWith(
        name,
        { upstream: `origin/${name}`, ahead: 1, behind: 2 },
        shown,
      );
      assert.match(
        diverged,
        /<span class="bubble-stat pull "><svg.*?<\/svg><span class="bubble-count">2<\/span><\/span><span class="bubble-stat push "><svg.*?<\/svg><span class="bubble-count">1<\/span><\/span>/,
      );
    }

    for (const quiet of [
      countsWith('main', { upstream: 'origin/main', ahead: 0, behind: 0 }),
      countsWith('main', undefined),
      countsWith('main', { upstream: 'origin/main', gone: true }),
      onMain(
        <>
          <RefBubble
            info={{ kind: 'branch', name: 'main' }}
            tracking={{ upstream: 'origin/main', ahead: 1, behind: 2 }}
          />
          <RefBubble info={{ kind: 'remote', name: 'origin/main' }} counts />
          <RefBubble info={{ kind: 'tag', name: 'v1' }} counts />
          <RefBubble info={{ kind: 'remote-tag', name: 'origin/v1' }} counts />
        </>,
      ),
    ]) {
      assert.doesNotMatch(quiet, /bubble-counts|bubble-stat|with-counts/);
    }
  });

  test('marks only the running direction of the running branch as running', () => {
    const behind = { upstream: 'origin/main', ahead: 0, behind: 2 };
    const ahead = { upstream: 'origin/main', ahead: 1, behind: 0 };
    tagWith(
      countsWith('main', behind, { head: 'main', tab: { pulling: true } }),
      '',
      'bubble-stat',
      'pull',
      'running',
    );
    tagWith(
      countsWith('main', ahead, { head: 'main', tab: { pushing: true } }),
      '',
      'bubble-stat',
      'push',
      'running',
    );
    assert.ok(
      !classesOf(
        tagWith(
          countsWith('main', behind, { head: 'main', tab: { pushing: true } }),
          '',
          'bubble-stat',
          'pull',
        ),
      ).has('running'),
    );
    tagWith(
      countsWith('side', behind, {
        head: 'main',
        tab: { pullingBranch: ['other', 'side'] },
      }),
      '',
      'bubble-stat',
      'pull',
      'running',
    );
    assert.ok(
      !classesOf(
        tagWith(
          countsWith('other', behind, {
            head: 'main',
            tab: { pullingBranch: ['side'] },
          }),
          '',
          'bubble-stat',
          'pull',
        ),
      ).has('running'),
    );
  });

  test('offers the menu of a detached HEAD commit where it was clicked, to check it out or bookmark it', () => {
    const hash = 'c'.repeat(40);
    const shell = createShellStore(noop);
    let bubble:
      | React.ReactElement<{ onContextMenu: (event: MenuEvent) => void }>
      | undefined;
    const Capture = () => (bubble = HeadBubble({ hash }));
    renderToStaticMarkup(
      <ShellStore value={shell}>
        <GitStore value={gitStore()}>
          <Capture />
        </GitStore>
      </ShellStore>,
    );
    assert.match(
      renderToStaticMarkup(bubble),
      new RegExp(
        `data-tip="HEAD is detached at ${hash}" data-tip-said="[^"]*&quot;name&quot;:&quot;${hash}&quot;[^"]*">HEAD ccccccc<`,
      ),
    );
    const kept: string[] = [];
    bubble?.props.onContextMenu({
      clientX: 3,
      clientY: 4,
      stopPropagation: () => kept.push('row'),
      preventDefault: () => kept.push('browser menu'),
    });
    assert.deepStrictEqual(kept, ['row', 'browser menu']);
    const shown = shell.getState().menu?.menu;
    assert.deepStrictEqual([shown?.x, shown?.y], [3, 4]);
    assert.deepStrictEqual(
      shown?.items.map((item) =>
        'separator' in item
          ? '-'
          : `${item.label}${item.disabled ? ':disabled' : ''}`,
      ),
      [
        'ccccccc:disabled',
        '-',
        strings.commits.checkout,
        '-',
        `${strings.remoteMenu.pull}:disabled`,
        `${strings.remoteMenu.push}:disabled`,
        '-',
        `${strings.historyMenu.merge}:disabled`,
        `${strings.historyMenu.rebase}:disabled`,
        `${strings.historyMenu.cherryPick}:disabled`,
        `${strings.historyMenu.revert}:disabled`,
        `${strings.historyMenu.reset}:disabled`,
        '-',
        strings.refMenu.create,
        `${strings.refMenu.rename}:disabled`,
        '-',
        `${strings.refMenu.delete}:disabled`,
        '-',
        strings.commits.addBookmark,
      ],
    );
  });
});

function layoutOf(markup: string): string {
  return markup
    .replaceAll(/\s(?!class=)[\w:-]+="[^"]*"/g, '')
    .replaceAll(/class="([^"]*)"/g, (_, names: string) => {
      const kept = names
        .split(/\s+/)
        .filter(
          (name) =>
            name !== '' &&
            !['checked-out', 'missing', 'running'].includes(name),
        );
      return `class="${kept.join(' ')}"`;
    });
}

const tracked = (ahead: number, behind: number): Tracking => ({
  upstream: 'origin/x',
  ahead,
  behind,
});

const branchRef = (name: string, tracking: Tracking): RefInfo => ({
  kind: 'branch',
  name,
  commit: 'a',
  tracking,
});

suite('Bubble copies', () => {
  const cases: {
    name: string;
    ref: RefInfo;
    shown: ShownGit;
  }[] = [
    {
      name: 'the checked-out branch, behind',
      ref: branchRef('main', tracked(0, 13)),
      shown: { head: 'main' },
    },
    {
      name: 'the checked-out branch, ahead',
      ref: branchRef('main', tracked(2, 0)),
      shown: { head: 'main' },
    },
    {
      name: 'the checked-out branch, diverged',
      ref: branchRef('main', tracked(1, 2)),
      shown: { head: 'main' },
    },
    {
      name: 'another branch, diverged',
      ref: branchRef('other', tracked(1, 2)),
      shown: { head: 'main' },
    },
    {
      name: 'a branch whose upstream is gone',
      ref: branchRef('gone', { upstream: 'origin/gone', gone: true }),
      shown: { head: 'main' },
    },
    {
      name: 'another branch checked out elsewhere',
      ref: branchRef('other', tracked(0, 1)),
      shown: { head: 'main', elsewhere: ['other'] },
    },
    {
      name: 'a branch level with its upstream',
      ref: branchRef('level', tracked(0, 0)),
      shown: { head: 'main' },
    },
    {
      name: 'a tag',
      ref: { kind: 'tag', name: 'v1.2', commit: 'a' },
      shown: { tagRemote: 'origin' },
    },
    {
      name: 'a remote branch',
      ref: {
        kind: 'remote',
        name: 'origin/main',
        commit: 'a',
        remote: 'origin',
      },
      shown: { head: 'main' },
    },
  ];
  for (const { name, ref, shown } of cases) {
    test(`draws the hidden copy the commit list measures of ${name} as the bubble itself, its counts alike, so the widths measured are those of the bubbles drawn`, () => {
      const look = lookOf({ type: 'ref', ref }, 'a');
      assert.strictEqual(
        layoutOf(renderToStaticMarkup(<BubbleReplica look={look} />)),
        layoutOf(
          shownIn(
            { ...shown, refs: [ref] },
            <RefBubble info={ref} tracking={ref.tracking} counts />,
          ),
        ),
      );
    });
  }

  test('draws the hidden copies of the other bubbles as the bubbles themselves', () => {
    const hash = 'a'.repeat(40);
    for (const [bubble, drawn] of [
      [{ type: 'head' }, <HeadBubble key="head" hash={hash} />],
      [{ type: 'bookmark' }, <CommitBubble key="bookmark" hash={hash} />],
      [{ type: 'stash' }, <StashBubble key="stash" />],
    ] as const) {
      assert.strictEqual(
        layoutOf(
          renderToStaticMarkup(<BubbleReplica look={lookOf(bubble, hash)} />),
        ),
        layoutOf(shownIn({}, drawn)),
      );
    }
  });
});
