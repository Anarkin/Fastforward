import { messageOf } from '../../lib/shared/errors';
import {
  Component,
  useEffect,
  useRef,
  useState,
  type ErrorInfo,
  type ReactNode,
} from 'react';
import { errorText } from '../../lib/page/errors';
import type { ToHost, ToWebview } from '../shared/protocol';
import {
  cancelOf,
  cancelReplaced,
  closingOf,
  windowConfirming,
  type Confirming,
} from './confirming';
import { ShellConfirm } from './confirmPopup';
import { TitleBar } from './titleBar';
import { strings } from '../../lib/shared/strings';

type Listen = (handler: (message: ToWebview) => void) => () => void;

export function Crash({
  title,
  error,
  onReload,
  listen,
  post,
}: {
  title: string;
  error: unknown;
  onReload: () => void;
  listen: Listen;
  post: (message: ToHost) => void;
}) {
  const [asking, setAsking] = useState<Confirming | undefined>(undefined);
  const askingRef = useRef<Confirming | undefined>(undefined);
  useEffect(
    () =>
      listen((message) => {
        const confirming = windowConfirming(message);
        if (confirming !== undefined) {
          const previous = askingRef.current;
          askingRef.current = confirming;
          setAsking(confirming);
          cancelReplaced(previous, confirming, post);
        }
      }),
    [listen, post],
  );
  const answer = (save: boolean) => {
    if (asking !== undefined) {
      askingRef.current = undefined;
      setAsking(undefined);
      post(closingOf(asking, save));
    }
  };
  return (
    <div className="app">
      <TitleBar title={title} />
      <div className="crash">
        <div className="error-message">
          {strings.app.crashed(messageOf(error))}
        </div>
        <button onClick={onReload}>{strings.app.reload}</button>
      </div>
      {asking !== undefined && (
        <ShellConfirm
          confirming={asking}
          onConfirm={() => answer(true)}
          onDontSave={() => answer(false)}
          onCancel={() => {
            const cancel = cancelOf(asking);
            askingRef.current = undefined;
            setAsking(undefined);
            if (cancel !== undefined) {
              post(cancel);
            }
          }}
        />
      )}
    </div>
  );
}

interface Props {
  readonly title: string;
  readonly onError: (message: string) => void;
  readonly listen: Listen;
  readonly post: (message: ToHost) => void;
  readonly children: ReactNode;
}

interface State {
  readonly crash?: { readonly error: unknown };
}

export class ErrorBoundary extends Component<Props, State> {
  override state: State = {};

  static getDerivedStateFromError(error: unknown): State {
    return { crash: { error } };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    this.props.onError(errorText(error) + (info.componentStack ?? ''));
  }

  override render() {
    const { crash } = this.state;
    return crash ? (
      <Crash
        title={this.props.title}
        error={crash.error}
        onReload={() => location.reload()}
        listen={this.props.listen}
        post={this.props.post}
      />
    ) : (
      this.props.children
    );
  }
}
