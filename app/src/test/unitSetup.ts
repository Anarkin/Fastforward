import { afterAll, beforeAll, vi } from 'vitest';
import { assertNothingLeft, stateNow } from './helpers/leaks';
import {
  letGoOfThePointer,
  loadPageLibrariesAsInTheApp,
} from './helpers/pageLibraries';

vi.resetModules();

vi.mock('../components/syntax/page/onigWasm', () => ({
  onigWasm: () => import('shiki/wasm'),
}));

beforeAll(async () => {
  await loadPageLibrariesAsInTheApp();
  letGoOfThePointer();
});

const before = stateNow();

afterAll(() => {
  assertNothingLeft(before);
});
