import { useId, useRef, useState } from 'react';
import { MenuButton } from '../../../lib/page/menu';
import { labelTip } from '../../../lib/page/tips';
import { Toolbar } from '../../../lib/page/toolbar';
import { focusNameAttribute } from '../../../lib/page/viewFocus';
import { strings } from '../../../lib/shared/strings';
import { useShell } from '../../../shell/page/store';
import type { AuthConfig } from '../shared/model';
import { usePaneScroll } from './paneScroll';
import { shownDraft } from './state';
import { useHttp, useHttpActions } from './store';

const authKinds: readonly AuthConfig['kind'][] = [
  'none',
  'bearer',
  'basic',
  'apiKey',
];

export function AuthPanel() {
  const ids = useId();
  const [showPassword, setShowPassword] = useState(false);
  const auth = useHttp((state) => shownDraft(state)?.auth);
  const scrolling = useShell((state) => state.scrolling);
  const paneRef = useRef<HTMLDivElement>(null);
  const onPaneScroll = usePaneScroll(
    paneRef,
    'leftScroll',
    `auth:${auth?.kind ?? 'none'}`,
  );
  const { setAuth, chooseAuthKind } = useHttpActions();
  if (auth === undefined) {
    return null;
  }

  return (
    <>
      <div className="http-subbar">
        <Toolbar>
          {authKinds.map((kind) => (
            <button
              key={kind}
              type="button"
              aria-pressed={auth.kind === kind}
              className={
                auth.kind === kind
                  ? 'nav-button worded toggle active'
                  : 'nav-button worded toggle'
              }
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => chooseAuthKind(kind)}
            >
              {strings.http.authKinds[kind]}
            </button>
          ))}
        </Toolbar>
      </div>
      <div className="column-body http-pane-body">
        {auth.kind === 'none' && (
          <div className="row empty">{strings.http.auth.noAuth}</div>
        )}
        {auth.kind !== 'none' && (
          <div
            ref={paneRef}
            className="http-scroll-pane"
            onScroll={onPaneScroll}
          >
            {auth.kind === 'bearer' && (
              <div className="http-fields">
                <label htmlFor={`${ids}token`}>{strings.http.auth.token}</label>
                <input
                  id={`${ids}token`}
                  className="prompt-input"
                  type="text"
                  {...{ [focusNameAttribute]: 'auth-bearer-token' }}
                  aria-label={strings.http.auth.token}
                  placeholder={strings.http.auth.tokenPlaceholder}
                  value={auth.token}
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(event) =>
                    setAuth({ kind: 'bearer', token: event.target.value })
                  }
                />
              </div>
            )}
            {auth.kind === 'basic' && (
              <div className="http-fields">
                <label htmlFor={`${ids}user`}>
                  {strings.http.auth.username}
                </label>
                <input
                  id={`${ids}user`}
                  className="prompt-input"
                  type="text"
                  {...{ [focusNameAttribute]: 'auth-basic-username' }}
                  aria-label={strings.http.auth.username}
                  placeholder={strings.http.auth.username}
                  value={auth.username}
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(event) =>
                    setAuth({ ...auth, username: event.target.value })
                  }
                />
                <label htmlFor={`${ids}pass`}>
                  {strings.http.auth.password}
                </label>
                <div className="http-password-row">
                  <input
                    id={`${ids}pass`}
                    className="prompt-input"
                    type={showPassword ? 'text' : 'password'}
                    {...{ [focusNameAttribute]: 'auth-basic-password' }}
                    aria-label={strings.http.auth.password}
                    placeholder={strings.http.auth.password}
                    value={auth.password}
                    spellCheck={false}
                    autoComplete="off"
                    onChange={(event) =>
                      setAuth({ ...auth, password: event.target.value })
                    }
                  />
                  <button
                    type="button"
                    className={
                      showPassword
                        ? 'nav-button worded toggle active'
                        : 'nav-button worded toggle'
                    }
                    aria-pressed={showPassword}
                    {...labelTip(strings.http.auth.showPasswordTip)}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => setShowPassword((shown) => !shown)}
                  >
                    {strings.http.auth.showPassword}
                  </button>
                </div>
              </div>
            )}
            {auth.kind === 'apiKey' && (
              <div className="http-fields">
                <span>{strings.http.auth.apiKeyIn}</span>
                <div>
                  <MenuButton
                    title={strings.http.auth.apiKeyIn}
                    label={strings.http.auth.apiKeyLocations[auth.in]}
                    scrolling={scrolling}
                    items={(['header', 'query'] as const).map((loc) => ({
                      label: strings.http.auth.apiKeyLocations[loc],
                      checked: auth.in === loc,
                      onClick: () => setAuth({ ...auth, in: loc }),
                    }))}
                  />
                </div>
                <label htmlFor={`${ids}key`}>
                  {strings.http.auth.apiKeyName}
                </label>
                <input
                  id={`${ids}key`}
                  className="prompt-input"
                  type="text"
                  {...{ [focusNameAttribute]: 'auth-apikey-key' }}
                  aria-label={strings.http.auth.apiKeyName}
                  placeholder={strings.http.auth.apiKeyName}
                  value={auth.key}
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(event) =>
                    setAuth({ ...auth, key: event.target.value })
                  }
                />
                <label htmlFor={`${ids}val`}>
                  {strings.http.auth.apiKeyValue}
                </label>
                <input
                  id={`${ids}val`}
                  className="prompt-input"
                  type="text"
                  {...{ [focusNameAttribute]: 'auth-apikey-value' }}
                  aria-label={strings.http.auth.apiKeyValue}
                  placeholder={strings.http.auth.apiKeyValue}
                  value={auth.value}
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(event) =>
                    setAuth({ ...auth, value: event.target.value })
                  }
                />
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}
