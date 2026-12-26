import { expect, test } from './app.ts';

test('Z zooms in with a click, out with Alt, and smoothly with a drag', async ({ app }) => {
	const { page } = app;
	const canvas = page.getByRole('application');
	const title = page.getByLabel('Page title');
	const place = async () => (await title.boundingBox())!;
	const start = await place();
	/** How large the page shows, and that the point pressed stayed where it was. */
	const zoomed = async (zoom: number, x: number, y: number) => {
		await expect.poll(async () => (await place()).width / start.width).toBeCloseTo(zoom, 2);
		const now = await place();
		expect(now.x).toBeCloseTo(x + (start.x - x) * zoom, 0);
		expect(now.y).toBeCloseTo(y + (start.y - y) * zoom, 0);
	};
	await page.keyboard.press('z');
	await expect(canvas).toHaveCSS('cursor', 'zoom-in');
	await page.mouse.click(400, 300);
	await zoomed(1.5, 400, 300);
	await page.keyboard.down('Alt');
	await expect(canvas).toHaveCSS('cursor', 'zoom-out');
	await page.mouse.click(400, 300);
	await zoomed(1, 400, 300);
	await page.mouse.click(400, 300);
	await zoomed(0.67, 400, 300);
	await page.keyboard.up('Alt');
	await expect(canvas).toHaveCSS('cursor', 'zoom-in');
	await page.mouse.click(400, 300);
	await zoomed(1, 400, 300);
	await app.drag([[500, 300], [620, 300]]);
	await zoomed(2, 500, 300);
	await app.drag([[500, 300], [380, 320]]);
	await zoomed(1, 500, 300);
});

test('zooming keeps the selection, and typing a z does not zoom', async ({ app }) => {
	const { page } = app;
	await page.keyboard.press('p');
	await page.mouse.click(400, 300);
	await page.mouse.click(600, 300);
	await page.keyboard.press('Enter');
	await page.keyboard.press('v');
	await page.mouse.click(500, 300);
	const bar = page.getByRole('toolbar', { name: 'Selection' });
	await expect(bar).toBeVisible();
	await page.keyboard.press('z');
	// The corner of the selection is under the pointer, but the Zoom tool is in hand.
	await page.mouse.click(603, 303);
	await expect(bar).toBeVisible();
	await page.keyboard.press('Control+1');
	await page.keyboard.press('t');
	await page.mouse.click(400, 500);
	await page.keyboard.type('zoo');
	await expect(page.getByRole('button', { name: 'Type', exact: true })).toHaveAttribute('aria-pressed', 'true');
	await expect(page.locator('.box')).toHaveText('zoo');
});
