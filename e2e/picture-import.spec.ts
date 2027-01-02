import { test } from '@playwright/test';
import { DESKTOP, PHONE, runFlow } from './picture-import-helpers';

// Made-up Vietcombank pictures, read by the real reader, on a phone and on a computer.
for (const size of [PHONE, DESKTOP]) {
  test(`picture import: missing lines, a second device, undo and delete at ${size.width}px`, async ({ browser }, testInfo) => {
    test.setTimeout(420_000);
    await runFlow(browser, size, `e2e-pictures-${size.name}`, {
      pictures: ['list-1', 'list-2'],
      read: 12,
      missing: 5,
      shot: async (page, name) => {
        await page.screenshot({ path: testInfo.outputPath(`${name}-${size.name}.png`), fullPage: true });
      },
    });
  });
}
