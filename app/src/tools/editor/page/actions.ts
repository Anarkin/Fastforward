import type { StoreApi } from 'zustand';
import type { EditorToHost } from '../shared/protocol';
import type { ToEditor } from './setup';
import type { EditorActions, EditorStoreState, KeptEditor } from './state';

type StreamActions = Pick<
  EditorActions,
  | 'listenEditor'
  | 'keptEditor'
  | 'answerEditorAsk'
  | 'editorKeeper'
  | 'registerStateFlush'
  | 'readEdited'
  | 'editText'
  | 'keepEditState'
  | 'saveText'
  | 'reloadEdited'
  | 'editSource'
  | 'saveIn'
  | 'reopenIn'
  | 'compareVersions'
  | 'viewEdited'
  | 'openHttp'
>;

const askOf = {
  askOverwrite: 'overwrite',
  askChangedOnDisk: 'changed',
} as const;

export function editorActions(
  set: StoreApi<EditorStoreState>['setState'],
  post: (message: EditorToHost) => void,
): {
  readonly actions: StreamActions;
  readonly heard: (message: ToEditor) => void;
  readonly forget: (tab: string) => void;
  readonly restore: (tab: string) => void;
  readonly flushState: (tab: string, releasing: boolean) => void;
  readonly flushStates: () => void;
} {
  const editorListeners = new Set<(message: ToEditor) => void>();
  const keptEditors = new Map<string, KeptEditor>();
  const openTabs = new Map<string, object>();
  const stateFlushers = new Map<string, (releasing: boolean) => void>();
  const openTabOf = (tab: string) => {
    const known = openTabs.get(tab);
    if (known !== undefined) {
      return known;
    }
    const open = {};
    openTabs.set(tab, open);
    return open;
  };
  const answered = (tab: string) =>
    set((state) => {
      if (!state.asks.has(tab)) {
        return state;
      }
      const asks = new Map(state.asks);
      asks.delete(tab);
      return { asks };
    });
  const listenEditor = (handler: (message: ToEditor) => void) => {
    editorListeners.add(handler);
    return () => {
      editorListeners.delete(handler);
    };
  };
  return {
    heard: (message) => {
      if (
        message.type === 'askOverwrite' ||
        message.type === 'askChangedOnDisk'
      ) {
        set((state) => ({
          asks: new Map(state.asks).set(message.tab, askOf[message.type]),
        }));
      }
      for (const handler of editorListeners) {
        handler(message);
      }
    },
    forget: (tab) => {
      keptEditors.delete(tab);
      openTabs.delete(tab);
      stateFlushers.delete(tab);
      answered(tab);
    },
    restore: (tab) => keptEditors.delete(tab),
    flushState: (tab, releasing) => {
      stateFlushers.get(tab)?.(releasing);
    },
    flushStates: () => {
      for (const flush of stateFlushers.values()) {
        flush(false);
      }
    },
    actions: {
      listenEditor,
      keptEditor: (tab) => keptEditors.get(tab),
      answerEditorAsk: answered,
      editorKeeper: (tab) => {
        const open = openTabOf(tab);
        return (kept) => {
          if (openTabs.get(tab) === open) {
            keptEditors.set(tab, kept);
          }
        };
      },
      registerStateFlush: (tab, flush) => {
        stateFlushers.set(tab, flush);
        return () => {
          if (stateFlushers.get(tab) === flush) {
            stateFlushers.delete(tab);
          }
        };
      },
      readEdited: (tab) => post({ type: 'readEdited', tab }),
      editText: (tab, update) => post({ type: 'editText', tab, update }),
      keepEditState: (tab, version, state, generation) =>
        post({
          type: 'editState',
          tab,
          version,
          ...(generation !== undefined && generation > 0 && { generation }),
          state: JSON.stringify(state),
        }),
      saveText: (tab, overwrite) =>
        post({
          type: 'saveText',
          tab,
          ...(overwrite?.readOnly === true && { overwriteReadOnly: true }),
          ...(overwrite?.changed === true && { overwriteChanged: true }),
        }),
      reloadEdited: (tab) => post({ type: 'reloadEdited', tab }),
      editSource: (tab, file) => post({ type: 'editSource', tab, file }),
      saveIn: (tab, encoding, bom) =>
        post({ type: 'saveIn', tab, encoding, bom }),
      reopenIn: (tab, encoding, discard) =>
        post({
          type: 'reopenIn',
          tab,
          encoding,
          ...(discard === true && { discard }),
        }),
      compareVersions: (tab) => post({ type: 'compareVersions', tab }),
      viewEdited: (tab, at) => post({ type: 'viewEdited', tab, at }),
      openHttp: (tab, at) => post({ type: 'openHttp', tab, at }),
    },
  };
}
