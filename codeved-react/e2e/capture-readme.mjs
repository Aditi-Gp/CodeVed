import { chromium, expect } from '@playwright/test';

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 910 }, deviceScaleFactor: 1 });
  await page.goto(new URL('/problemlist', process.env.CODEVED_FRONTEND_URL || 'http://localhost').href);
  await page.getByRole('searchbox').fill('sum of two');
  await page.getByRole('article').filter({ hasText: 'Sum of Two Numbers' }).getByRole('link').click();
  await expect(page.getByRole('heading', { name: 'Sum of Two Numbers' })).toBeVisible();
  await page.getByLabel('Language').selectOption('python');
  await page.getByPlaceholder('Write your solution here...').fill('a, b = map(int, input().split())\nprint(a + b)');
  await page.getByRole('button', { name: /▸ Run/ }).click();
  await expect(page.getByText('All public examples passed')).toBeVisible();
  await page.screenshot({ path: 'docs/codeved-ui.png', animations: 'disabled' });
} finally {
  await browser.close();
}
