import type { Page } from 'playwright-core';
import { onTestFinished } from 'vitest';

export async function rounded(page: Page, radius = '6px'): Promise<void> {
  onTestFinished(async () => {
    await page.evaluate(() => {
      document.body.style.removeProperty('--radius');
    });
  });
  await page.evaluate((value) => {
    document.body.style.setProperty('--radius', value);
  }, radius);
}
