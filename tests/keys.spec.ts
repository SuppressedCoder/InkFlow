import { expect, test } from './app.ts';

test('the keys of Illustrator move, copy, repeat, and show things', async ({ app }) => {
	const { page } = app;
	await page.keyboard.press('p');
	await page.mouse.click(300, 300);
	await page.mouse.click(400, 300);
	await page.keyboard.press('Enter');
	await page.keyboard.press('v');
	// Alt leaves the drawing in place and moves a copy, and Ctrl+D goes on from there.
	await page.keyboard.down('Alt');
	await app.drag([[320, 300], [320, 400]]);
	await page.keyboard.up('Alt');
	await page.keyboard.press('Control+d');
	for (const y of [300, 400, 500]) await expect.poll(() => app.inkIn(340, y - 5, 20, 10)).toBeGreaterThan(20);
	await page.keyboard.press('Control+z');
	await expect.poll(() => app.inkIn(340, 495, 20, 10)).toBe(0);
	await expect.poll(() => app.inkIn(340, 395, 20, 10)).toBeGreaterThan(20);

	const bar = page.getByRole('toolbar', { name: 'Selection' });
	await page.keyboard.press('Control+a');
	await expect(bar).toBeVisible();
	await page.keyboard.press('Control+Shift+A');
	await expect(bar).toHaveCount(0);

	await page.mouse.click(320, 300);
	await page.getByRole('button', { name: 'Size' }).click();
	const top = page.getByRole('textbox', { name: 'Distance from the top' });
	const before = Number(await top.inputValue());
	await page.getByRole('button', { name: 'Size' }).evaluate((b) => (b as HTMLElement).blur());
	await page.keyboard.press('ArrowDown');
	await page.keyboard.press('Shift+ArrowDown');
	await expect(top).toHaveValue(String(before + 11));
	await page.keyboard.press('a');
	await expect(page.locator('[data-anchor]')).toHaveCount(2);
	await page.keyboard.press('Escape');

	// H moves the page, and Ctrl+0 brings everything back into view.
	await page.keyboard.press('h');
	for (let i = 0; i < 3; i++) await app.drag([[900, 200], [900, 700]]);
	await expect.poll(() => app.inkIn(200, 100, 400, 500)).toBe(0);
	await page.keyboard.press('Control+0');
	await expect.poll(() => app.inkIn(200, 100, 900, 600)).toBeGreaterThan(20);
	await page.keyboard.press('Control+k');
	await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
});
