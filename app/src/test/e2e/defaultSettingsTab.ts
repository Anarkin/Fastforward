import type { Page } from 'playwright-core';

export async function openDefaultSettings(page: Page): Promise<void> {
  await page.evaluate(() =>
    window.bridge.post({ type: 'openDefaultSettings' }),
  );
}
