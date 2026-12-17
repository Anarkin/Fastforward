import { labelTip } from '../../../lib/page/tips';
import { useEffect, useState } from 'react';
import type { LastFetch } from '../shared/protocol';
import { fetchStatus } from './fetchStatus';
import { useGit, useGitActions } from './store';
import { strings } from '../../../lib/shared/strings';
import { StatusDot } from '../../../lib/page/statusDot';
import { Toolbar } from '../../../lib/page/toolbar';

const clockTick = 30_000;

function fetchTitle(
  { succeeded, failed }: LastFetch,
  failing: boolean,
  now: number,
): string {
  const since = (time: number) => now - time;
  if (failing && failed !== undefined) {
    return strings.navigation.couldNotFetchTitle(
      since(failed),
      succeeded === undefined ? undefined : since(succeeded),
    );
  }
  return succeeded === undefined
    ? strings.navigation.fetch
    : strings.navigation.fetchedTitle(since(succeeded));
}

function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), clockTick);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export function NavButtons() {
  const fetching = useGit((state) => state.tab.fetching);
  const autoFetch = useGit((state) => state.autoFetch);
  const autoFetchMinutes = useGit((state) => state.autoFetchMinutes);
  const lastFetch = useGit((state) => state.lastFetch);
  const { fetch: onFetch, changeAutoFetch: onAutoFetch } = useGitActions();
  const now = Math.max(
    useNow(),
    lastFetch.succeeded ?? 0,
    lastFetch.failed ?? 0,
  );
  const status = fetchStatus(lastFetch, autoFetch ? autoFetchMinutes : 0, now);
  const title = fetchTitle(lastFetch, status === 'failed', now);
  return (
    <Toolbar>
      <Toolbar className="pin-pair">
        <button
          className={`nav-button worded ${fetching ? 'running' : ''}`}
          {...labelTip(title)}
          disabled={fetching}
          onClick={onFetch}
        >
          {strings.navigation.fetchFace}
          {!fetching && (status === 'stale' || status === 'failed') && (
            <StatusDot
              tone={status === 'failed' ? 'error' : 'warning'}
              className={`fetch-mark ${status}`}
            />
          )}
        </button>
        <button
          className={`nav-button toggle worded ${autoFetch ? 'active' : ''}`}
          {...labelTip(strings.navigation.fetchEvery(autoFetchMinutes))}
          aria-pressed={autoFetch}
          disabled={autoFetchMinutes === 0}
          onClick={() => onAutoFetch(!autoFetch)}
        >
          {strings.navigation.autoFetchFace}
        </button>
      </Toolbar>
    </Toolbar>
  );
}
