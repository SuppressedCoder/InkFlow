import { expect, launch, start, test } from './app.ts';

/** Set to a Postgres server on which these tests may make databases. */
const SERVER = process.env.INKFLOW_TEST_POSTGRES ?? '';

test('two devices show the same notes, also while both have them open', async ({ page, browser, claude }) => {
	expect(SERVER, 'INKFLOW_TEST_POSTGRES names the test database').not.toBe('');
	const cloud = await start('dev-cloud', [SERVER, '0']);
	const options = { rail: true, claudeUrl: claude.url, syncUrl: cloud.line };
	test.setTimeout(60_000);
	const laptop = await launch(page, options);
	const other = await browser.newContext();
	const tablet = await launch(await other.newPage(), options);

	const signIn = async (app: typeof laptop.app) => {
		const { page } = app;
		await app.settings('Sync');
		const settings = page.getByRole('dialog', { name: 'Settings' });
		await settings.getByLabel('Email').fill('student@example.com');
		await settings.getByRole('button', { name: 'Email me a link' }).click();
		await settings.getByLabel(/type the code/).fill('000000');
		await settings.getByRole('button', { name: 'Sign in' }).click();
		await expect(settings.getByRole('alert')).toContainText('That code is wrong');
		await settings.getByLabel(/type the code/).fill('123456');
		await settings.getByRole('button', { name: 'Sign in' }).click();
		await expect(settings.getByRole('status')).toContainText('Up to date at');
		await page.keyboard.press('Escape');
	};

	const one = laptop.app.page;
	const two = tablet.app.page;
	await laptop.app.newPage('Osmosis');
	await one.mouse.click(700, 400);
	await one.keyboard.type('Water moves through a membrane');
	await one.keyboard.press('Escape');
	await one.waitForTimeout(700);
	await signIn(laptop.app);
	await signIn(tablet.app);

	// The tablet's own empty notebook made way for the real one.
	await expect(two.getByRole('treeitem', { name: 'Osmosis' })).toBeVisible();
	await expect(two.getByRole('treeitem', { name: 'My notebook' })).toHaveCount(1);
	await two.getByRole('treeitem', { name: 'Osmosis' }).click();
	const text = (p: typeof one) => p.getByRole('application').getByText(/Water moves/);
	await expect(text(two)).toHaveText('Water moves through a membrane');

	// Both have the page open. What one writes appears on the other, and the other way round.
	await tablet.app.pen([[650, 550], [700, 600], [800, 560]]);
	await expect.poll(() => tablet.app.inkIn(640, 540, 180, 80)).toBeGreaterThan(50);
	// Saving takes a moment, and sending waits for a pause in the writing.
	await two.waitForTimeout(3000);
	await expect
		.poll(
			async () => {
				await one.evaluate(() => window.dispatchEvent(new Event('focus')));
				return laptop.app.inkIn(640, 540, 180, 80);
			},
			{ timeout: 20_000, intervals: [3000] }
		)
		.toBeGreaterThan(50);

	await tablet.close();
	await other.close();
	await laptop.close();
	cloud.stop();
});
