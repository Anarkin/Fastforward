import { afterAll, afterEach, beforeAll, vi } from 'vitest';
import { watchConsoleErrors } from './helpers/consoleErrors';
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

const consoleErrors = watchConsoleErrors(console);

afterEach(() => {
  const printed = consoleErrors.taken();
  if (printed.length > 0) {
    throw new Error(
      `This test printed an error to the console, as a handler of a page that threw does while its test passes:\n${printed.join('\n')}`,
    );
  }
});

afterAll(() => {
  consoleErrors.stop();
  assertNothingLeft(before);
});
