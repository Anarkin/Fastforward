import {
  createHighlighterCore,
  type HighlighterCore,
  type LanguageRegistration,
} from 'shiki/core';
import { createOnigurumaEngine } from 'shiki/engine/oniguruma';
import { bundledLanguagesInfo } from 'shiki/langs';
import { onceMade } from '../../../lib/page/onceMade';
import { forgetCached } from './cache';
import { onigWasm } from './onigWasm';
import { theme } from './engine';

const registered = new Map<string, LanguageRegistration>();
const generations = new Map<string, number>();

export const generationOf = (language: string) =>
  generations.get(language) ?? 0;

function embeddersOf(loaded: ReadonlySet<string>): Set<string> {
  const stale = new Set<string>();
  const embeds = (language: string) =>
    loaded.has(language) || stale.has(language);
  for (let grew = true; grew;) {
    grew = false;
    for (const {
      name,
      embeddedLangs = [],
      embeddedLangsLazy = [],
    } of registered.values()) {
      if (
        !stale.has(name) &&
        !loaded.has(name) &&
        [...embeddedLangs, ...embeddedLangsLazy].some(embeds)
      ) {
        stale.add(name);
        grew = true;
      }
    }
  }
  return stale;
}

const highlighterMade = onceMade(() =>
  createHighlighterCore({
    themes: [theme],
    engine: createOnigurumaEngine(onigWasm()),
  }),
);
export let ready: HighlighterCore | undefined;
export let grammars = 0;

const loading = new Map<string, Promise<void>>();
let registerQueue: Promise<void> = Promise.resolve();

export async function loadLanguages(
  languages: readonly string[],
): Promise<HighlighterCore> {
  const highlighter = await highlighterMade();
  const loaded = new Set(highlighter.getLoadedLanguages());
  const wanted = new Set(languages);
  const waiting: Promise<void>[] = [];
  const toLoad: (typeof bundledLanguagesInfo)[number][] = [];
  for (const info of bundledLanguagesInfo) {
    if (!wanted.has(info.id)) {
      continue;
    }
    const pending = loading.get(info.id);
    if (pending !== undefined) {
      waiting.push(pending);
    } else if (!loaded.has(info.id)) {
      toLoad.push(info);
    }
  }
  if (toLoad.length > 0) {
    const task = (async () => {
      const imported = await Promise.all(
        toLoad.map(async (info) => ({
          id: info.id,
          module: await info.import(),
        })),
      );
      const apply = registerQueue.then(async () => {
        const currentLoaded = new Set(highlighter.getLoadedLanguages());
        const fresh = imported.filter(({ id }) => !currentLoaded.has(id));
        if (fresh.length === 0) {
          return;
        }
        await highlighter.loadLanguage(...fresh.map(({ module }) => module));
        const registrations = fresh.flatMap(({ module }) => module.default);
        for (const registration of registrations) {
          registered.set(registration.name, registration);
        }
        const newlyLoaded = new Set(
          registrations
            .map(({ name }) => name)
            .filter((name) => !currentLoaded.has(name)),
        );
        const stale = embeddersOf(newlyLoaded);
        for (const language of stale) {
          generations.set(language, generationOf(language) + 1);
        }
        forgetCached(stale);
        grammars += 1;
      });
      registerQueue = apply.catch(() => undefined);
      await apply;
    })().finally(() => {
      for (const info of toLoad) {
        if (loading.get(info.id) === task) {
          loading.delete(info.id);
        }
      }
    });
    for (const info of toLoad) {
      loading.set(info.id, task);
    }
    waiting.push(task);
  }
  if (waiting.length > 0) {
    await Promise.all(waiting);
  }
  ready = highlighter;
  return highlighter;
}

export function makeHighlighter(): Promise<HighlighterCore> {
  return loadLanguages([]);
}
