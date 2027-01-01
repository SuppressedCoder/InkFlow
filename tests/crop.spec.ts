import { contrast, expect, test } from './app.ts';
import { PNG } from './files.ts';

test('a picture is cropped, keeps its crop, and can be uncropped', async ({ app }) => {
	const { page } = app;
	await page.setInputFiles('input[type=file]', { name: 'red.png', mimeType: 'image/png', buffer: PNG });
	const frame = page.locator('[data-object]:has(img)');
	const at = async () => {
		const { x, y, width, height } = (await frame.boundingBox())!;
		return [x, y, width, height].map(Math.round);
	};
	await expect(frame).toBeVisible();
	const [x, y, w, h] = (await at()) as [number, number, number, number];
	const grip = (name: string) => page.locator(`[data-grip="${name}"]`);
	const pull = async (name: string, dx: number, dy: number) => {
		const { x, y, width, height } = (await grip(name).boundingBox())!;
		const from = [x + width / 2, y + height / 2] as const;
		await app.drag([[...from], [from[0] + dx, from[1] + dy]]);
	};

	await page.getByRole('button', { name: 'Crop' }).click();
	await pull('top left', 100, 50);
	await pull('right', -40, 0);
	await page.keyboard.press('Enter');
	const cropped = [x + 100, y + 50, w - 140, h - 50];
	await expect.poll(at).toEqual(cropped);
	const picture = (await frame.locator('img').boundingBox())!;
	expect([picture.x, picture.y, picture.width, picture.height].map(Math.round)).toEqual([x, y, w, h]);

	await app.saved();
	await page.reload();
	await expect.poll(at).toEqual(cropped);

	// Esc leaves the crop as it was, and Reset brings back the whole picture.
	await page.keyboard.press('v');
	await page.mouse.dblclick(x + 150, y + 100);
	await pull('bottom', 0, -60);
	await page.keyboard.press('Escape');
	await expect.poll(at).toEqual(cropped);
	// So does Undo, which would otherwise take back something behind it.
	await page.keyboard.press('Enter');
	await pull('bottom', 0, -60);
	await page.getByRole('button', { name: 'Undo', exact: true }).click();
	await expect(grip('top')).toHaveCount(0);
	await expect.poll(at).toEqual(cropped);
	await page.keyboard.press('Enter');
	await page.getByRole('button', { name: 'Reset' }).click();
	expect(await contrast(page.getByRole('button', { name: 'Done' }))).toBeGreaterThan(4.5);
	// A press beside the picture is as good as Done.
	await page.mouse.click(x - 60, y - 60);
	await expect(grip('top')).toHaveCount(0);
	await expect.poll(at).toEqual([x, y, w, h]);
	await page.keyboard.press('Control+z');
	await expect.poll(at).toEqual(cropped);
});
