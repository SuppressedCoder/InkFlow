import type { Browser, BrowserContextOptions, Page } from '@playwright/test';
import { start } from '../tests/app.ts';
import { addPicture, canvas, expect, open, pictureWidth, press, test as base, write } from './app.ts';

/** Set to a Postgres server on which these tests may make databases. */
const SERVER = process.env.INKFLOW_TEST_POSTGRES ?? '';
const EMAIL = 'student@example.com';

/** `device` opens a browser of its own that syncs with an online copy made for the test. */
const test = base.extend<{ device: () => Promise<Page>; cloud: string }>({
	// eslint-disable-next-line no-empty-pattern
	cloud: async ({}, use) => {
		expect(SERVER, 'INKFLOW_TEST_POSTGRES names the test database').not.toBe('');
		const cloud = await start('dev-cloud', [SERVER, '0']);
		await use(cloud.line);
		cloud.stop();
	},
	device: async ({ browser, cloud, contextOptions }, use) => {
		const contexts: Awaited<ReturnType<Browser['newContext']>>[] = [];
		await use(async () => {
			const options: BrowserContextOptions = { ...contextOptions, serviceWorkers: 'block' };
			const context = await browser.newContext(options);
			contexts.push(context);
			await context.addInitScript((url) => Object.assign(globalThis, { INKFLOW_SYNC_URL: url }), cloud);
			const page = await context.newPage();
			await open(page);
			return page;
		});
		for (const context of contexts) await context.close();
	}
});

/** What the link in the mail leads to. The stand-in server makes its codes from the address. */
const LINK = `/?code=${EMAIL.replace('@', '-')}`;

async function openSettings(page: Page, hasTouch: boolean) {
	await expect(page.getByLabel('Page title')).toBeVisible();
	const button = page.getByRole('button', { name: 'Settings', exact: true });
	if (!(await button.isVisible())) await press(page.getByLabel('Show the sidebar'), hasTouch);
	await press(button, hasTouch);
	const settings = page.getByRole('dialog', { name: 'Settings' });
	await press(settings.getByRole('tab', { name: 'Sync' }), hasTouch);
	return settings;
}

async function askForMail(page: Page, hasTouch: boolean) {
	const settings = await openSettings(page, hasTouch);
	await settings.getByLabel('Email').fill(EMAIL);
	await press(settings.getByRole('button', { name: 'Email me a link' }), hasTouch);
	await expect(settings.getByLabel(/type the code/)).toBeVisible();
	return settings;
}

async function signIn(page: Page, hasTouch: boolean, code = '123456') {
	const settings = await askForMail(page, hasTouch);
	await settings.getByLabel(/type the code/).fill(code);
	await press(settings.getByRole('button', { name: 'Sign in' }), hasTouch);
	await expect(settings.getByRole('status')).toContainText('Up to date at');
	await page.reload();
}

test('two browsers show the same notes and pictures', async ({ device, hasTouch }) => {
	test.setTimeout(60_000);
	const one = await device();
	await write(one, hasTouch, 'Water moves through a membrane');
	await addPicture(one);
	await one.waitForTimeout(2000);
	await signIn(one, hasTouch);

	const two = await device();
	await signIn(two, hasTouch);
	await expect(canvas(two).getByText('Water moves through a membrane')).toBeVisible();
	await expect.poll(() => pictureWidth(two)).toBe(10);

	// What one writes reaches the other, which has the page open.
	await write(two, hasTouch, 'from high to low');
	await two.waitForTimeout(4000);
	await one.evaluate(() => window.dispatchEvent(new Event('online')));
	await expect(canvas(one).getByText('from high to low')).toBeVisible();
});

test('the link in the mail signs in the browser that asked', async ({ device, hasTouch }) => {
	const page = await device();
	await askForMail(page, hasTouch);
	const fromMail = await page.context().newPage();
	await fromMail.goto(LINK);
	await expect(fromMail.getByText(`You are signed in as ${EMAIL}`)).toBeVisible();
	expect(new URL(fromMail.url()).search).toBe('');
	const settings = await openSettings(fromMail, hasTouch);
	await expect(settings.getByRole('status')).toContainText('Up to date at');
});

test('a link that opens in another browser gives a code to paste', async ({ device, hasTouch }) => {
	const asked = await device();
	await askForMail(asked, hasTouch);
	const other = await device();
	await other.goto(LINK);
	const code = await other.getByRole('dialog', { name: 'One more step' }).locator('output').textContent();

	// A phone may have closed the app meanwhile. It still knows who asked.
	await asked.reload();
	const settings = await openSettings(asked, hasTouch);
	await settings.getByLabel(/type the code/).fill(code!);
	await press(settings.getByRole('button', { name: 'Sign in' }), hasTouch);
	await expect(settings.getByRole('status')).toContainText('Up to date at');
});
