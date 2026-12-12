import { chromium } from '@playwright/test';
import { writeFile } from 'node:fs/promises';

const site = 'https://www.codeved.org';
const simulateCatalogueOutage = process.env.CODEVED_SIMULATE_CATALOGUE_OUTAGE === '1';
const browser = await chromium.launch();
const observations = [];
const safeUrl = value => {
  const { origin, pathname } = new URL(value);
  return origin + pathname;
};
try {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 768, height: 1024 }, { width: 390, height: 844 }]) {
    const context = await browser.newContext({ viewport });
    if (simulateCatalogueOutage) {
      await context.route('**/api/problems', route => route.fulfill({
        status: 503, headers: { 'Access-Control-Allow-Origin': site }, json: { error: 'Browser-only outage fixture' },
      }));
    }
    const page = await context.newPage();
    let events;
    page.on('pageerror', error => events?.push({ type: 'page-error', name: error.name }));
    page.on('console', message => {
      if (message.type() === 'error') events?.push({ type: 'console-error', text: message.text().slice(0, 250) });
    });
    page.on('requestfailed', request => events?.push({ type: 'request-failed', url: safeUrl(request.url()), error: request.failure()?.errorText }));
    page.on('response', response => {
      const request = response.request();
      if (['document', 'fetch', 'xhr'].includes(request.resourceType()) || response.status() >= 400) {
        events?.push({ type: request.resourceType(), url: safeUrl(response.url()), status: response.status(), responseStartMs: request.timing().responseStart });
      }
    });
    for (const route of ['/', '/problemlist', '/compiler', '/login&register', '/dashboard']) {
      events = [];
      const observation = { viewport, route, events };
      observations.push(observation);
      try {
        const response = await page.goto(site + route, { waitUntil: 'domcontentloaded', timeout: 20000 });
        observation.status = response?.status();
        observation.title = await page.title();
        if (route === '/problemlist') {
          await page.getByText(/Loading problems/i).waitFor({ state: 'hidden', timeout: 18000 });
          await page.getByText(/checking for updates/i).waitFor({ state: 'hidden', timeout: 18000 });
          observation.problemCount = await page.getByRole('article').count();
          observation.catalogueErrorVisible = await page.getByText(/Failed to load problems|temporarily unavailable/i).isVisible();
          observation.savedCatalogueVisible = await page.getByText(/Showing a saved catalogue\. The live catalogue is unavailable/i).isVisible();
          if (observation.problemCount && !observation.savedCatalogueVisible) {
            const card = page.getByRole('article').first();
            const title = await card.getByRole('heading').innerText();
            const link = card.getByRole('link', { name: /view & solve/i });
            await link.click();
            await page.getByRole('heading', { name: title, exact: true }).waitFor({ timeout: 10000 });
            await page.getByPlaceholder('Write your solution here...').waitFor({ timeout: 10000 });
            observation.editorVisible = true;
            const language = page.getByLabel('Language');
            await language.selectOption('python');
            observation.languageValue = await language.inputValue();
          }
        }
        if (route === '/dashboard') {
          await page.getByText(/Session Invalid/).waitFor({ timeout: 10000 });
          observation.signedOutState = true;
        }
      } catch (error) {
        observation.error = error.name;
      }
    }
    events = undefined;
    await context.close();
  }
} finally {
  await browser.close();
}
const report = JSON.stringify({ checkedAt: new Date().toISOString(), site, simulateCatalogueOutage, observations }, null, 2);
if (process.argv[2]) await writeFile(process.argv[2], report + '\n');
console.log(report);
if (simulateCatalogueOutage && observations.some(row => row.route === '/problemlist'
  && (!row.savedCatalogueVisible || !row.problemCount))) process.exitCode = 1;
