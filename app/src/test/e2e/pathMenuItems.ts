import type { Locator } from 'playwright-core';

const literally = (text: string) =>
  text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);

export const pathMenuItem = (within: Locator, label: string): Locator =>
  within
    .locator('.open-with-menu .menu-item')
    .filter({ hasText: new RegExp(`^${literally(label)}$`) });
