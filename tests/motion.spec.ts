import { expect, test } from './app.ts';

/** The other tests ask for no motion, so that nothing they measure is still moving. */
test.use({ contextOptions: { reducedMotion: 'no-preference' }, rail: true });

const widthOf = (selector: string) => (document.querySelector(selector) as HTMLElement).offsetWidth;

test('panels slide over a page that is laid out once, and only when none was open', async ({ app }) => {
	const { page } = app;
	const nav = page.getByRole('navigation', { name: 'Notebooks' });
	const wide = 1280;
	expect(await page.evaluate(widthOf, 'main')).toBeLessThan(wide);

	/** Every width the page has, and whether anything was moving, until all is still. */
	const watch = (key: string) =>
		page.evaluate(async (key) => {
			const widths = new Set<number>();
			let moved = false;
			const press = { key, ctrlKey: true, bubbles: true, cancelable: true };
			document.body.dispatchEvent(new KeyboardEvent('keydown', press));
			const end = performance.now() + 600;
			while (performance.now() < end) {
				await new Promise(requestAnimationFrame);
				widths.add(document.querySelector('main')!.offsetWidth);
				moved ||= document.querySelectorAll('nav, aside').values().some((el) => el.getAnimations().length > 0);
			}
			return { widths: [...widths], moved };
		}, key);

	expect(await watch('\\')).toEqual({ widths: [wide], moved: true });
	await expect(nav).toHaveCount(0);
	const back = await watch('\\');
	expect(back.moved).toBe(true);
	expect(back.widths).toHaveLength(1);

	await page.getByRole('button', { name: 'Flashcards' }).click();
	await expect(page.getByRole('complementary')).toHaveCSS('translate', 'none');
	await page.getByRole('tab', { name: 'Quizzes' }).click();
	await expect(page.getByRole('complementary', { name: 'Quizzes' })).toBeVisible();
	const moving = () => page.getByRole('complementary').evaluate((el) => el.getAnimations().length);
	expect(await moving()).toBe(0);
	await page.getByRole('button', { name: 'Close Quizzes' }).click();
	await expect(page.getByRole('complementary')).toHaveCount(0);
	expect(await page.evaluate(() => [document.documentElement.scrollLeft, document.body.scrollLeft])).toEqual([0, 0]);
});

test('the pen draws while a dialog is still fading out', async ({ app }) => {
	const { page } = app;
	await page.keyboard.press('b');
	await page.keyboard.press('Control+k');
	const dialog = page.locator('dialog');
	await expect(dialog).toBeVisible();
	// Slowed down, so that the stroke is sure to fall in the time it takes to leave.
	await page.addStyleTag({ content: 'dialog, dialog::backdrop { transition-duration: 1s !important }' });
	await page.keyboard.press('Escape');
	await app.pen([[500, 400], [600, 410], [700, 400]]);
	await expect.poll(() => app.inkIn(490, 380, 220, 50)).toBeGreaterThan(100);
	await expect(dialog).toHaveCount(0);
});

test('a dialog opens again while it is leaving, and one can follow another', async ({ app }) => {
	const { page } = app;
	const settings = page.getByRole('dialog', { name: 'Settings' });
	await page.keyboard.press('Control+k');
	await settings.getByRole('button', { name: 'Close' }).click();
	await page.keyboard.press('Control+k');
	await expect(settings).toBeVisible();
	await page.waitForTimeout(400);
	await expect(settings).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(settings).toHaveCount(0);

	await page.keyboard.press('Control+f');
	await page.getByRole('combobox', { name: 'Search' }).fill('settings');
	await page.keyboard.press('Enter');
	await expect(settings).toBeVisible();
	await page.waitForTimeout(400);
	await expect(settings).toBeVisible();
});

test('with less motion nothing slides, and the page moves without a delay', async ({ app }) => {
	const { page } = app;
	await page.emulateMedia({ reducedMotion: 'reduce' });
	const seen = await page.evaluate(async () => {
		const press = { key: '\\', ctrlKey: true, bubbles: true, cancelable: true };
		document.body.dispatchEvent(new KeyboardEvent('keydown', press));
		await new Promise(requestAnimationFrame);
		const rails = document.querySelectorAll('nav').length;
		const world = document.querySelector<HTMLElement>('.world')!;
		void world.offsetWidth;
		world.style.transform = 'translate(80px, 0) scale(1)';
		return { rails, late: world.getAnimations().some((a) => a instanceof CSSTransition) };
	});
	expect(seen).toEqual({ rails: 0, late: false });
});
