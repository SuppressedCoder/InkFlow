import { expect, test, type App } from './app.ts';

/** Writes something and selects it with the lasso. */
async function writeAndSelect(app: App): Promise<void> {
	await app.page.getByLabel('Pen 1').click();
	await app.pen([[300, 300], [350, 330], [400, 300]]);
	await app.pen([[420, 300], [420, 330]]);
	await app.page.keyboard.press('q');
	await app.drag([[260, 260], [460, 260], [460, 370], [260, 370], [260, 262]]);
}

test('Windows reads handwriting without Claude, and it becomes a text box', async ({ app }) => {
	const { page } = app;
	// Stands in for the reader of Windows, which the desktop app calls.
	let strokes: [number, number][][] = [];
	await page.route('**/handwriting/*', async (route) => {
		if (route.request().url().endsWith('/on')) return route.fulfill({ json: true });
		({ strokes } = route.request().postDataJSON());
		return route.fulfill({ json: 'Cells divide\n- mitosis' });
	});
	await app.call('setting_set', { key: 'ai.on', value: false });
	await app.open();
	await writeAndSelect(app);
	await expect(page.getByRole('button', { name: 'Equation' })).toHaveCount(0);
	await page.getByRole('button', { name: 'Text', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'Handwriting to text' });
	await expect(dialog.getByAltText('Your handwriting')).toBeVisible();
	const field = dialog.getByRole('textbox', { name: 'Text' });
	await expect(field).toHaveValue('Cells divide\n- mitosis');
	await expect(dialog.getByRole('button', { name: 'Read again' })).toHaveCount(0);
	expect(strokes).toHaveLength(2);
	expect(strokes[1]![0]![0] - strokes[0]![0]![0]).toBeCloseTo(120, 0);

	await field.fill('');
	await expect(dialog.getByRole('button', { name: 'Add below' })).toBeDisabled();
	await field.fill('Cells split\n- mitosis');
	await dialog.getByRole('button', { name: 'Replace handwriting' }).click();
	await expect(page.locator('[data-object] p')).toHaveText(['Cells split', '- mitosis']);
	await expect.poll(() => app.inkIn(290, 290, 8, 60)).toBe(0);
	await page.keyboard.press('Control+z');
	await expect(page.locator('[data-object]')).toHaveCount(0);
	await expect.poll(() => app.inkIn(290, 290, 130, 60)).toBeGreaterThan(100);
});

test('Claude reads handwriting where the computer can’t, with the math in it', async ({ app, claude }) => {
	const { page } = app;
	await writeAndSelect(app);
	claude.replies.push({ text: [JSON.stringify({ text: 'So $x^2 = 4$ here', unsure: 'here or hers' })] });
	await page.getByRole('button', { name: 'Text', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'Handwriting to text' });
	await dialog.getByLabel('Claude API key').fill('sk-good');
	await dialog.getByRole('button', { name: 'Save key' }).click();
	await expect(dialog.getByRole('textbox', { name: 'Text' })).toHaveValue('So $x^2 = 4$ here');
	await expect(dialog).toContainText('here or hers');
	expect(claude.requests[0].messages[0].content[0].type).toBe('image');
	await dialog.getByRole('button', { name: 'Add below' }).click();
	await expect(page.locator('[data-object] .equation')).toHaveAttribute('aria-label', 'x^2 = 4');
	await expect.poll(() => app.inkIn(290, 290, 130, 60)).toBeGreaterThan(100);
});
