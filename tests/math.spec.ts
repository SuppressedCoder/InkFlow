import { expect, test } from './app.ts';

test('typed math becomes an equation, and one undo brings back what was typed', async ({ app }) => {
	const { page } = app;
	await page.mouse.click(400, 300);
	const box = page.locator('[data-object]');
	await page.keyboard.type('Here y = x^2 - 3');
	await expect(box.locator('.equation')).toHaveCount(0);
	await page.keyboard.type(' is a curve');
	await expect(box.locator('.equation')).toHaveAttribute('aria-label', 'y = x^{2} - 3');

	await page.keyboard.press('Control+z');
	await page.keyboard.press('Control+z');
	await expect(box.locator('.equation')).toHaveCount(0);
	await expect(box).toContainText('y = x^2 - 3');
	await page.keyboard.type(' and more words');
	await expect(box.locator('.equation')).toHaveCount(0);

	await page.keyboard.press('Enter');
	await page.keyboard.type('a = b/2');
	await page.keyboard.press('Escape');
	await expect(box.locator('.equation')).toHaveAttribute('aria-label', 'a = \\frac{b}{2}');

	await app.saved();
	await app.open();
	await expect(box.locator('.equation .katex')).toHaveCount(1);
	const hits = await app.call<{ snippet: string }[]>('search', { query: 'frac', limit: 5 });
	expect(hits[0]!.snippet).toContain('$a = \\');
});

test('LaTeX can be typed, clicked, and changed', async ({ app }) => {
	const { page } = app;
	await page.mouse.click(400, 300);
	await page.keyboard.type('So $\\sqrt{2}$');
	const box = page.locator('[data-object]');
	// While the cursor is in it, the source shows with the result under it.
	await expect(box.locator('.tex.open')).toHaveText('$\\sqrt{2}$');
	await expect(box.locator('.tex-preview .katex')).toBeVisible();
	await page.keyboard.type(' it is');
	await expect(box.locator('.tex')).toBeHidden();
	await box.locator('.equation').click();
	await page.keyboard.type(' + 1');
	await page.keyboard.press('Escape');
	await expect(box.locator('.equation')).toHaveAttribute('aria-label', '\\sqrt{2} + 1');
	await expect(box).toContainText('it is');

	await page.mouse.click(400, 500);
	await page.keyboard.press('Alt+=');
	await page.keyboard.type('\\pi');
	await page.keyboard.press('Escape');
	await expect(box.nth(1).locator('.equation')).toHaveAttribute('aria-label', '\\pi');
});

test('prices, code, and math that is switched off stay as they are', async ({ app }) => {
	const { page } = app;
	await page.mouse.click(400, 300);
	await page.keyboard.type('From $5 to $10 with `x^2 + 1` in it');
	await page.keyboard.press('Escape');
	await expect(page.locator('[data-object] code')).toHaveText('x^2 + 1');
	await expect(page.locator('.equation')).toHaveCount(0);

	await page.keyboard.press('Control+,');
	await page.getByLabel('Turn typed math into equations').uncheck();
	await page.keyboard.press('Escape');
	await page.mouse.click(400, 500);
	await page.keyboard.type('y = x^2 as typed');
	await page.keyboard.press('Escape');
	await expect(page.getByText('y = x^2 as typed')).toBeVisible();
});

test('a flashcard stores its math as LaTeX and shows it first', async ({ app }) => {
	const { page } = app;
	await page.keyboard.press('Control+Shift+k');
	const front = page.getByLabel('Front', { exact: true });
	if (!(await front.isVisible())) await page.getByRole('button', { name: 'New card' }).click();
	await front.fill('Solve x^2 = 9');
	await page.getByLabel('Back', { exact: true }).fill('x = 3 or x = -3');
	await expect(page.getByLabel('How the math will look').locator('.katex')).toHaveCount(3);
	await page.getByRole('button', { name: 'Add card' }).click();
	await expect(page.locator('article .katex')).toHaveCount(3);
	const tree = await app.call<{ page: { id: string }[] }>('tree_load');
	const cards = await app.call<{ front: string }[]>('card_list', { page_id: tree.page[0]!.id });
	expect(cards.map((c) => c.front)).toEqual(['Solve $x^{2} = 9$']);
});

test('search shows equations typeset', async ({ app }) => {
	const { page } = app;
	await page.mouse.click(400, 300);
	await page.keyboard.type('Energy E = mc^2 matters');
	await page.keyboard.press('Escape');
	await app.saved();
	await page.keyboard.press('Control+k');
	await page.getByRole('combobox').fill('energy');
	await expect(page.getByRole('option').locator('.katex')).toBeVisible();
});
