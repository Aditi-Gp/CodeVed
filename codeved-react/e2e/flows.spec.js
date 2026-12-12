import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

async function openSum(page) {
  await page.goto('/problemlist');
  await page.getByRole('searchbox', { name: 'Search problems' }).fill('sum of two');
  await page.getByRole('article').filter({ hasText: 'Sum of Two Numbers' }).getByRole('link').click();
  await expect(page.getByRole('heading', { name: 'Sum of Two Numbers' })).toBeVisible();
}

test('register, search, run, submit, see history and log out', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/CodeVed/);
  await page.getByRole('link', { name: 'Sign in', exact: true }).first().click();
  await page.getByRole('button', { name: 'user.create' }).click();
  const name = 'e2e-' + randomUUID().slice(0, 8);
  await page.getByLabel('Username').fill(name);
  await page.getByLabel('Email Address').fill(name + '@example.test');
  await page.getByLabel('Password').fill('disposable-test-password');
  await page.getByRole('button', { name: /compile & run/i }).click();
  await expect(page).toHaveURL(/\/dashboard\/?$/);
  await openSum(page);
  await page.getByLabel('Language').selectOption('python');
  await page.getByPlaceholder('Write your solution here...').fill('a,b=map(int,input().split())\nprint(a+b)');
  await page.getByRole('button', { name: /▸ Run/ }).click();
  await expect(page.getByText('All public examples passed')).toBeVisible();
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(page.getByText('✓ Accepted', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: /Dashboard/ }).click();
  await expect(page.getByText('Sum of Two Numbers', { exact: true })).toBeVisible();
  await openSum(page);
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page.getByRole('button', { name: 'Submit', exact: true })).toBeDisabled();
});

test('invalid credentials show an error and keep the sign-in form', async ({ page }) => {
  await page.goto('/login&register');
  await page.getByLabel('Email Address').fill('missing@example.test');
  await page.getByLabel('Password').fill('invalid-password');
  await page.getByRole('button', { name: /execute/i }).click();
  await expect(page.getByText(/invalid credentials|incorrect|invalid email/i)).toBeVisible();
  await expect(page).toHaveURL(/login&register/);
});

test('a transient catalogue failure retries once and persistent failure exposes Retry', async ({ page }) => {
  let failures = 2;
  let observed = 0;
  await page.route('**/api/problems', route => {
    observed++;
    if (observed <= failures) return route.fulfill({ status: 503, json: { error: 'Unavailable' } });
    return route.continue();
  });
  await page.goto('/problemlist');
  await expect(page.getByRole('alert')).toContainText('temporarily unavailable');
  expect(observed).toBe(2);
  failures = 3;
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('searchbox')).toBeVisible();
  expect(observed).toBe(4);
});

test('a saved catalogue stays searchable during a subsequent outage', async ({ page }) => {
  await page.goto('/problemlist');
  await expect(page.getByRole('heading', { name: 'Sum of Two Numbers' })).toBeVisible();
  await page.route('**/api/problems', route => route.fulfill({ status: 503, json: { error: 'Unavailable' } }));
  await page.reload();
  await expect(page.getByRole('status')).toContainText('The live catalogue is unavailable');
  await page.getByRole('searchbox').fill('sum of two');
  await expect(page.getByRole('article')).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'Sum of Two Numbers' })).toBeVisible();
});

test('mobile and tablet catalogue show accessible search and navigation', async ({ page }) => {
  for (const viewport of [{ width: 390, height: 844 }, { width: 768, height: 1024 }]) {
    await page.setViewportSize(viewport);
    await page.goto('/problemlist');
    await expect(page.getByRole('heading', { name: 'The Curriculum' })).toBeVisible();
    await expect(page.getByRole('searchbox')).toBeVisible();
    if (viewport.width < 768) await page.getByRole('button', { name: 'menu' }).click();
    await expect(page.getByRole('navigation').getByRole('link', { name: 'Compiler' })).toBeVisible();
  }
});

test('compilation errors, runtime errors and execution deadlines reach the editor', async ({ page }) => {
  await openSum(page);
  await page.getByLabel('Language').selectOption('python');
  const editor = page.getByPlaceholder('Write your solution here...');
  await editor.fill('def invalid syntax');
  await page.getByRole('button', { name: /▸ Run/ }).click();
  await expect(page.getByText(/SyntaxError/)).toBeVisible();
  await editor.fill('raise RuntimeError("fixture runtime error")');
  await page.getByRole('button', { name: /▸ Run/ }).click();
  await expect(page.getByText(/fixture runtime error/)).toBeVisible();
  await editor.fill('import time\ntime.sleep(20)');
  await page.getByRole('button', { name: /▸ Run/ }).click();
  await expect(page.getByText(/exceeded its .* time limit/)).toBeVisible({ timeout: 30000 });
});

test('a transport failure can recover and a rejected session is cleared', async ({ page }) => {
  let failed = false;
  await page.route('**/api/problems', route => {
    if (!failed) {
      failed = true;
      return route.abort('connectionfailed');
    }
    return route.continue();
  });
  await page.goto('/problemlist');
  await expect(page.getByRole('searchbox')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('codeved_token', 'expired-browser-fixture'));
  await page.goto('/dashboard');
  await expect(page.getByText(/Session Invalid/)).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('codeved_token'))).toBeNull();
});
