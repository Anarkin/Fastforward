import { createContext, useContext } from 'react';
import { createStore, useStore, type StoreApi } from 'zustand';
import {
  pagedSelectionKept,
  type PagedCache,
  type PagedStream,
} from '../../../components/viewer/page/pagedTypes';
import { maxFindLength } from '../../../components/viewer/shared/protocol';
import { TabLife } from '../../../lib/page/tabLife';
import { strings } from '../../../lib/shared/strings';
import { noViews, type ToolViews } from '../../../shell/page/toolViews';
import {
  contentTypeForRawFormat,
  type AuthConfig,
  type KeyValueRow,
  type RawFormat,
  type RequestDraft,
} from '../shared/model';
import type { HttpToHost } from '../shared/protocol';
import { syncParamsFromUrl, urlFromParams } from '../shared/querySync';
import {
  httpStoreDefaults,
  type HeldBodyEditor,
  type HttpStoreActions,
  type HttpStoreSource,
  type HttpStoreState,
  type HttpUiViewPatch,
} from './state';
import { defaultUiView, httpViewSchema, type HttpUiView } from './tabView';

function mergeUiView(base: HttpUiView, change: HttpUiViewPatch): HttpUiView {
  const focus = 'focus' in change ? change.focus : base.focus;
  const leftScroll =
    'leftScroll' in change ? change.leftScroll : base.leftScroll;
  const headersScroll =
    'headersScroll' in change ? change.headersScroll : base.headersScroll;
  const imageScroll =
    'imageScroll' in change ? change.imageScroll : base.imageScroll;
  const imageScale =
    'imageScale' in change ? change.imageScale : base.imageScale;
  const responseSideways =
    'responseSideways' in change
      ? change.responseSideways
      : base.responseSideways;
  const responseMode =
    'responseMode' in change ? change.responseMode : base.responseMode;
  const responseEncoding =
    'responseEncoding' in change
      ? change.responseEncoding
      : base.responseEncoding;
  const responseLanguage =
    'responseLanguage' in change
      ? change.responseLanguage
      : base.responseLanguage;
  return {
    leftSection: change.leftSection ?? base.leftSection,
    rightSection: change.rightSection ?? base.rightSection,
    leftShare: change.leftShare ?? base.leftShare,
    ...(focus !== undefined && { focus }),
    ...(leftScroll !== undefined && { leftScroll }),
    ...(headersScroll !== undefined && { headersScroll }),
    ...(imageScroll !== undefined && { imageScroll }),
    ...(imageScale !== undefined && { imageScale }),
    ...(responseSideways !== undefined && { responseSideways }),
    ...(responseMode !== undefined && { responseMode }),
    ...(responseEncoding !== undefined && { responseEncoding }),
    ...(responseLanguage !== undefined && { responseLanguage }),
    responsePlace: change.responsePlace ?? base.responsePlace,
    responseFinding: change.responseFinding ?? base.responseFinding,
    responseQuery: change.responseQuery ?? base.responseQuery,
    responseOptions: change.responseOptions ?? base.responseOptions,
    responseCurrent: change.responseCurrent ?? base.responseCurrent,
    bodyFinding: change.bodyFinding ?? base.bodyFinding,
    bodyReplacing: change.bodyReplacing ?? base.bodyReplacing,
    bodyQuery: change.bodyQuery ?? base.bodyQuery,
    bodyOptions: change.bodyOptions ?? base.bodyOptions,
    bodyReplacement: change.bodyReplacement ?? base.bodyReplacement,
  };
}

function withoutKey<T>(
  map: ReadonlyMap<string, T>,
  key: string,
): ReadonlyMap<string, T> {
  if (!map.has(key)) {
    return map;
  }
  const copy = new Map(map);
  copy.delete(key);
  return copy;
}

const maxCachedHttpTabs = 3;

const managedContentTypes = new Set([
  'application/json',
  'application/xml',
  'text/html',
  'text/plain',
  'application/x-www-form-urlencoded',
]);

function syncManagedMimeHeader(
  headers: readonly KeyValueRow[],
  wanted: string,
): readonly KeyValueRow[] {
  const idx = headers.findIndex(
    (h) => h.enabled && h.name.trim().toLowerCase() === 'content-type',
  );
  if (idx === -1) {
    return headers;
  }
  const existing = headers[idx];
  const currentMime = (existing?.value.split(';')[0] ?? '')
    .trim()
    .toLowerCase();
  if (!managedContentTypes.has(currentMime) || existing?.value === wanted) {
    return headers;
  }
  return headers.map((h, i) => (i === idx ? { ...h, value: wanted } : h));
}

function syncContentTypeHeader(
  headers: readonly KeyValueRow[],
  format: RawFormat,
): readonly KeyValueRow[] {
  return syncManagedMimeHeader(headers, contentTypeForRawFormat(format));
}

function defaultPartNameFromFile(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  const stem = (dot > 0 ? fileName.slice(0, dot) : fileName).trim();
  return stem !== '' ? stem : 'file';
}

function defaultAuthFor(kind: AuthConfig['kind']): AuthConfig {
  switch (kind) {
    case 'none':
      return { kind: 'none' };
    case 'bearer':
      return { kind: 'bearer', token: '' };
    case 'basic':
      return { kind: 'basic', username: '', password: '' };
    case 'apiKey':
      return { kind: 'apiKey', in: 'header', key: '', value: '' };
    default:
      return kind satisfies never;
  }
}

function initialLeftSectionFor(draft: RequestDraft): HttpUiView['leftSection'] {
  if (draft.body.kind !== 'none') {
    return 'body';
  }
  if (draft.params.length > 0) {
    return 'params';
  }
  if (draft.headers.length > 0) {
    return 'headers';
  }
  if (draft.auth.kind !== 'none') {
    return 'auth';
  }
  return 'params';
}

export function createHttpStore(
  post: (message: HttpToHost) => void,
  initial: Partial<HttpStoreSource> = {},
  views: ToolViews = noViews,
): StoreApi<HttpStoreState> {
  return createStore<HttpStoreState>()((set, get) => {
    const pagedListeners = new Set<(message: PagedStream) => void>();
    const heldEditors = new Map<string, HeldBodyEditor>();
    const bodyFlushers = new Map<string, (force?: boolean) => void>();
    const keptAuths = new Map<
      string,
      Partial<Record<AuthConfig['kind'], AuthConfig>>
    >();
    const seededTabs = new Set<string>();
    let nextRequest = 1;

    const tabs = new TabLife(
      views,
      httpViewSchema,
      {
        viewOf: (tab) => get().uiViews.get(tab) ?? defaultUiView,
        restore: (tab, saved) => {
          seededTabs.add(tab);
          heldEditors.delete(tab);
          set((state) => ({
            uiViews: new Map(state.uiViews).set(tab, {
              ...defaultUiView,
              ...saved,
            }),
          }));
        },
        forget: (tab) => {
          seededTabs.delete(tab);
          heldEditors.delete(tab);
          bodyFlushers.delete(tab);
          keptAuths.delete(tab);
          set((state) => ({
            uiViews: withoutKey(state.uiViews, tab),
            caches: withoutKey(state.caches, tab),
            selections: withoutKey(state.selections, tab),
            imageZooms: withoutKey(state.imageZooms, tab),
          }));
        },
      },
      () => get().tab,
    );

    const setUiFor = (tab: string, change: HttpUiViewPatch) => {
      seededTabs.add(tab);
      set((state) => ({
        uiViews: new Map(state.uiViews).set(
          tab,
          mergeUiView(state.uiViews.get(tab) ?? defaultUiView, change),
        ),
      }));
      tabs.changed(tab);
    };

    const updateCache = (
      tab: string,
      change: (prev: PagedCache) => PagedCache,
    ) => {
      if (!seededTabs.has(tab) && get().tab !== tab) {
        return;
      }
      set((state) => {
        const next = new Map(state.caches);
        const updated = change(next.get(tab) ?? {});
        next.delete(tab);
        next.set(tab, updated);
        while (next.size > maxCachedHttpTabs) {
          const oldest = [...next.keys()].find((key) => key !== state.tab);
          if (oldest === undefined) {
            break;
          }
          next.delete(oldest);
        }
        return { caches: next };
      });
    };

    const rememberAuth = (tab: string, auth: AuthConfig) => {
      if (auth.kind === 'none') {
        return;
      }
      const existing = keptAuths.get(tab) ?? {};
      keptAuths.set(tab, { ...existing, [auth.kind]: auth });
    };

    const mutateDraft = (transform: (draft: RequestDraft) => RequestDraft) => {
      const initialTab = get().tab;
      if (initialTab !== undefined) {
        bodyFlushers.get(initialTab)?.(false);
      }
      const { tab, session } = get();
      if (tab === undefined || session === undefined || session.tab !== tab) {
        return;
      }
      const nextDraft = transform(session.draft);
      set({ session: { ...session, draft: nextDraft } });
      post({ type: 'updateDraft', tab, draft: nextDraft });
    };

    const actions: HttpStoreActions = {
      receive: (message) => {
        if (
          message.type === 'bytes' ||
          message.type === 'text' ||
          message.type === 'found' ||
          message.type === 'lineStarts' ||
          message.type === 'rows'
        ) {
          for (const listener of pagedListeners) {
            listener(message);
          }
          return;
        }
        if (message.type === 'viewing') {
          return;
        }
        const leaving = get().tab;
        switch (message.type) {
          case 'show': {
            const incomingTab = message.session.tab;
            tabs.showing(incomingTab, leaving);
            if (!seededTabs.has(incomingTab)) {
              seededTabs.add(incomingTab);
              set((state) => ({
                uiViews: new Map(state.uiViews).set(incomingTab, {
                  ...defaultUiView,
                  leftSection: initialLeftSectionFor(message.session.draft),
                }),
              }));
            }
            set({
              tab: incomingTab,
              session: message.session,
            });
            tabs.settled(leaving, incomingTab);
            return;
          }
          case 'hide':
            set({ tab: undefined, session: undefined });
            tabs.settled(leaving, undefined);
            return;
          case 'closed':
            if (get().tab === message.tab) {
              set({ tab: undefined, session: undefined });
            }
            tabs.closed(message.tab);
            return;
          case 'sending':
            set((state) => {
              if (state.session?.tab !== message.tab) {
                return state;
              }
              const { error: _dropped, ...withoutError } = state.session;
              return {
                session: {
                  ...withoutError,
                  sending: message.sending,
                  ...(message.error !== undefined && { error: message.error }),
                },
              };
            });
            return;
          case 'responded': {
            const isPrettyToggle = message.kind === 'pretty';
            if (seededTabs.has(message.tab) || get().tab === message.tab) {
              const currentUi = get().uiViews.get(message.tab) ?? defaultUiView;
              const hadResponse =
                get().session?.tab === message.tab &&
                get().session?.response !== undefined;
              if (isPrettyToggle) {
                setUiFor(message.tab, {
                  responsePlace: 0,
                  responseSideways: undefined,
                });
              } else {
                setUiFor(message.tab, {
                  ...(hadResponse ? {} : { rightSection: 'body' }),
                  headersScroll: undefined,
                  imageScroll: undefined,
                  imageScale: undefined,
                  responseSideways: undefined,
                  responsePlace: 0,
                  responseMode:
                    currentUi.responseMode === 'hex' ? 'hex' : undefined,
                  responseEncoding: undefined,
                  responseLanguage: undefined,
                });
              }
            }
            set((state) => {
              let nextSession = state.session;
              if (nextSession?.tab === message.tab) {
                const { error: _dropped, ...withoutError } = nextSession;
                nextSession = {
                  ...withoutError,
                  sending: false,
                  response: message.response,
                };
              }
              return {
                caches: withoutKey(state.caches, message.tab),
                selections: withoutKey(state.selections, message.tab),
                ...(isPrettyToggle
                  ? {}
                  : { imageZooms: withoutKey(state.imageZooms, message.tab) }),
                ...(nextSession !== state.session && { session: nextSession }),
              };
            });
            return;
          }
          case 'partFileChosen': {
            const currentSession = get().session;
            if (currentSession?.tab !== message.tab) {
              return;
            }
            let autoNamed = false;
            const nextMultipart = currentSession.draft.body.multipart.map(
              (row) => {
                if (row.id !== message.rowId) {
                  return row;
                }
                const fillName = row.name.trim() === '';
                if (fillName) {
                  autoNamed = true;
                }
                const { inferFileName: _dropInfer, ...rest } = row;
                return {
                  ...rest,
                  ...(fillName && {
                    name: defaultPartNameFromFile(message.fileName),
                  }),
                  kind: 'file' as const,
                  value: message.file,
                  fileName: message.fileName,
                };
              },
            );
            const nextDraft: RequestDraft = {
              ...currentSession.draft,
              body: {
                ...currentSession.draft.body,
                multipart: nextMultipart,
              },
            };
            set({ session: { ...currentSession, draft: nextDraft } });
            if (autoNamed) {
              post({ type: 'updateDraft', tab: message.tab, draft: nextDraft });
            }
            return;
          }
        }
      },
      keepTabs: () => {
        for (const flush of bodyFlushers.values()) {
          flush(true);
        }
        tabs.flush();
      },
      releaseTab: (tab) => {
        bodyFlushers.get(tab)?.(true);
        return tabs.release(tab, get().tab);
      },
      uiOf: (tab) =>
        tab === undefined
          ? defaultUiView
          : (get().uiViews.get(tab) ?? defaultUiView),
      updateUi: (change) => {
        const { tab } = get();
        if (tab !== undefined) {
          setUiFor(tab, change);
        }
      },
      setLeftSection: (leftSection) => {
        const { tab } = get();
        if (tab === undefined || get().uiOf(tab).leftSection === leftSection) {
          return;
        }
        setUiFor(tab, { leftSection, leftScroll: undefined });
      },
      setRightSection: (rightSection) => get().updateUi({ rightSection }),
      setLeftShare: (share) =>
        get().updateUi({
          leftShare: Math.min(0.8, Math.max(0.2, share)),
        }),
      setMethod: (method) => mutateDraft((draft) => ({ ...draft, method })),
      setUrl: (url) =>
        mutateDraft((draft) => ({
          ...draft,
          url,
          params: syncParamsFromUrl(url, draft.params),
        })),
      setParams: (params) =>
        mutateDraft((draft) => ({
          ...draft,
          params,
          url: urlFromParams(draft.url, params),
        })),
      setHeaders: (headers) => mutateDraft((draft) => ({ ...draft, headers })),
      setVariables: (variables) =>
        mutateDraft((draft) => ({ ...draft, variables })),
      setAuth: (auth) => {
        const { tab } = get();
        if (tab !== undefined) {
          rememberAuth(tab, auth);
        }
        mutateDraft((draft) => ({ ...draft, auth }));
      },
      chooseAuthKind: (kind) => {
        if (get().session?.draft.auth.kind !== kind) {
          get().updateUi({ leftScroll: undefined });
        }
        mutateDraft((draft) => {
          if (draft.auth.kind === kind) {
            return draft;
          }
          const { tab } = get();
          if (tab !== undefined) {
            rememberAuth(tab, draft.auth);
          }
          const restored =
            tab === undefined ? undefined : keptAuths.get(tab)?.[kind];
          return { ...draft, auth: restored ?? defaultAuthFor(kind) };
        });
      },
      setBodyKind: (kind) => {
        if (get().session?.draft.body.kind !== kind) {
          get().updateUi({ leftScroll: undefined });
        }
        mutateDraft((draft) => ({
          ...draft,
          headers:
            kind === 'urlencoded'
              ? syncManagedMimeHeader(
                  draft.headers,
                  'application/x-www-form-urlencoded',
                )
              : kind === 'raw'
                ? syncContentTypeHeader(draft.headers, draft.body.rawFormat)
                : draft.headers,
          body: { ...draft.body, kind },
        }));
      },
      setRawFormat: (rawFormat) =>
        mutateDraft((draft) => ({
          ...draft,
          headers: syncContentTypeHeader(draft.headers, rawFormat),
          body: { ...draft.body, rawFormat },
        })),
      clearRawFile: () =>
        mutateDraft((draft) => {
          const {
            rawFile: _rawFile,
            rawFileVariables: _rawFileVariables,
            ...restBody
          } = draft.body;
          return {
            ...draft,
            body: restBody,
          };
        }),
      setUrlencodedRows: (urlencoded) =>
        mutateDraft((draft) => ({
          ...draft,
          body: { ...draft.body, urlencoded },
        })),
      setMultipartRows: (multipart) =>
        mutateDraft((draft) => ({
          ...draft,
          body: { ...draft.body, multipart },
        })),
      chooseMultipartFile: (rowId) => {
        const { tab } = get();
        if (tab !== undefined) {
          post({ type: 'choosePartFile', tab, rowId });
        }
      },
      setOptions: (change) =>
        mutateDraft((draft) => ({
          ...draft,
          options: { ...draft.options, ...change },
        })),
      updateRawBody: (targetTab, rawText, rawEditor) => {
        const { session } = get();
        if (session !== undefined && session.tab === targetTab) {
          set({
            session: {
              ...session,
              draft: { ...session.draft, rawText },
              ...(rawEditor !== undefined && { rawEditor }),
            },
          });
        }
        post({
          type: 'updateRawEditor',
          tab: targetTab,
          rawText,
          ...(rawEditor !== undefined && { rawEditor }),
        });
      },
      sendRequest: () => {
        const { tab } = get();
        if (tab !== undefined) {
          bodyFlushers.get(tab)?.(false);
          post({ type: 'send', tab });
        }
      },
      cancelRequest: () => {
        const { tab } = get();
        if (tab !== undefined) {
          post({ type: 'cancel', tab });
        }
      },
      setPretty: (pretty) => {
        const { tab } = get();
        if (tab !== undefined) {
          post({ type: 'setPretty', tab, pretty });
        }
      },
      askBodyFind: (replacing) => {
        const { tab } = get();
        if (tab === undefined) {
          return;
        }
        setUiFor(tab, {
          bodyFinding: true,
          ...(replacing === true && { bodyReplacing: true }),
        });
        set((state) => ({
          bodyFindAsks: { tab, count: (state.bodyFindAsks?.count ?? 0) + 1 },
        }));
      },
      askBodyFormat: () =>
        set((state) => ({ bodyFormatAsks: state.bodyFormatAsks + 1 })),
      setBodyFindCount: (bodyFindCount) => set({ bodyFindCount }),
      heldBodyEditor: (tab) => heldEditors.get(tab),
      holdBodyEditor: (tab, held) => {
        if (seededTabs.has(tab) || get().tab === tab) {
          heldEditors.set(tab, held);
        }
      },
      rawEditorOf: (tab) => {
        const { session } = get();
        return session?.tab === tab ? session.rawEditor : undefined;
      },
      registerBodyFlush: (tab, flush) => {
        bodyFlushers.set(tab, flush);
        return () => {
          if (bodyFlushers.get(tab) === flush) {
            bodyFlushers.delete(tab);
          }
        };
      },
      askResponseFind: () => {
        const { tab } = get();
        if (tab === undefined) {
          return;
        }
        setUiFor(tab, { responseFinding: true });
        set((state) => ({
          responseFindAsks: {
            tab,
            count: (state.responseFindAsks?.count ?? 0) + 1,
          },
        }));
      },
      selectAllResponse: () =>
        set((state) => ({ allAsked: state.allAsked + 1 })),
      postPaged: (message) => post(message),
      listenPaged: (handler) => {
        pagedListeners.add(handler);
        return () => {
          pagedListeners.delete(handler);
        };
      },
      copyWholeResponse: (as, encoding) => {
        const { tab } = get();
        if (tab !== undefined) {
          post({ type: 'copyWhole', tab, as, encoding });
        }
      },
      readWholeResponseText: (tab, encoding, onRead) => {
        nextRequest += 1;
        const request = nextRequest;
        const off = get().listenPaged((msg) => {
          if (
            msg.type === 'text' &&
            msg.tab === tab &&
            msg.request === request
          ) {
            off();
            if (msg.text !== undefined) {
              onRead(msg.text);
            }
          }
        });
        post({ type: 'readText', tab, encoding, request });
        return off;
      },
      findResponseText: (tab, encoding, query, options, onMatches, raw) => {
        if (query.length > maxFindLength) {
          onMatches({ matches: [], done: true });
          return () => {};
        }
        nextRequest += 1;
        const request = nextRequest;
        const off = get().listenPaged((msg) => {
          if (
            msg.type === 'found' &&
            msg.tab === tab &&
            msg.request === request
          ) {
            onMatches({
              matches: msg.matches,
              done: msg.done,
            });
          }
        });
        post({
          type: 'findText',
          tab,
          encoding,
          query,
          options,
          request,
          ...(raw === true && { raw: true }),
        });
        return () => {
          off();
          post({ type: 'stopFind', tab, request });
        };
      },
      keepResponseFind: (tab, change) => {
        if (change.search !== undefined || change.current !== undefined) {
          setUiFor(tab, {
            ...(change.search !== undefined && {
              responseQuery: change.search.query,
              responseOptions: change.search.options,
            }),
            ...(change.current !== undefined && {
              responseCurrent: change.current,
            }),
          });
        }
        if (change.found !== undefined) {
          const { found } = change;
          updateCache(tab, (prev) => ({ ...prev, found }));
        }
      },
      placeOfResponse: (tab) => get().uiOf(tab).responsePlace,
      keepResponsePlace: (tab, responsePlace) => {
        if (get().uiOf(tab).responsePlace !== responsePlace) {
          setUiFor(tab, { responsePlace });
        }
      },
      keepRows: (tab, rows) => updateCache(tab, (prev) => ({ ...prev, rows })),
      keepText: (tab, text) => updateCache(tab, (prev) => ({ ...prev, text })),
      keepColors: (tab, colors) =>
        updateCache(tab, (prev) => ({ ...prev, colors })),
      keepBytes: (tab, bytes) =>
        updateCache(tab, (prev) => {
          const { bytes: _old, ...rest } = prev;
          return bytes === undefined ? rest : { ...rest, bytes };
        }),
      keepSideways: (tab, sw) => {
        const current = get().uiOf(tab).responseSideways;
        setUiFor(tab, {
          responseSideways: typeof sw === 'function' ? sw(current) : sw,
        });
      },
      keepSelection: (tab, body, version, kept) => {
        const next = pagedSelectionKept(kept, body, version);
        set((state) => ({
          selections:
            next === undefined
              ? withoutKey(state.selections, tab)
              : new Map(state.selections).set(tab, next),
        }));
      },
      setImageZoom: (tab, zoom) => {
        if (get().uiOf(tab).imageScale !== zoom?.scale) {
          setUiFor(tab, { imageScale: zoom?.scale });
        }
        set((state) => {
          const prev = state.imageZooms.get(tab);
          if (prev?.scale === zoom?.scale && prev?.shown === zoom?.shown) {
            return state;
          }
          return { imageZooms: new Map(state.imageZooms).set(tab, zoom) };
        });
      },
      setImageShown: (tab, shown) =>
        set((state) => {
          const prev = state.imageZooms.get(tab);
          if (prev?.shown === shown) {
            return state;
          }
          return {
            imageZooms: new Map(state.imageZooms).set(tab, { ...prev, shown }),
          };
        }),
    };

    return {
      ...httpStoreDefaults,
      ...initial,
      ...actions,
    };
  });
}

export const HttpStore = createContext<StoreApi<HttpStoreState> | undefined>(
  undefined,
);

export function useHttpStore(): StoreApi<HttpStoreState> {
  const store = useContext(HttpStore);
  if (store === undefined) {
    throw new Error(strings.errors.storeOutsideProvider('http'));
  }
  return store;
}

export function useHttp<T>(select: (state: HttpStoreState) => T): T {
  return useStore(useHttpStore(), select);
}

export function useHttpActions(): HttpStoreActions {
  return useHttpStore().getState();
}
