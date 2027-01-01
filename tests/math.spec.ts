import type { Locator } from '@playwright/test';
import { expect, test, type App } from './app.ts';
import type { FakeClaude } from './fake-claude.ts';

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

	await app.settings('Writing');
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
	await page.keyboard.press('Control+f');
	await page.getByRole('combobox').fill('energy');
	await expect(page.getByRole('option').locator('.katex')).toBeVisible();
});

/** Writes something, selects it, and has Claude read it. */
async function readInk(app: App, claude: FakeClaude, ...answers: object[]): Promise<Locator> {
	const { page } = app;
	await app.call('setting_set', { key: 'ai.on', value: true });
	await page.keyboard.press('Control+j');
	await page.getByLabel('Claude API key').fill('sk-good');
	await page.getByRole('button', { name: 'Save key' }).click();
	await expect(page.getByLabel('Question')).toBeVisible();
	await page.keyboard.press('Escape');

	await page.getByLabel('Pen 1').click();
	await app.pen([[300, 300], [350, 330], [400, 300]]);
	await page.keyboard.press('q');
	await app.drag([[260, 260], [440, 260], [440, 370], [260, 370], [260, 262]]);
	claude.replies.push(...answers.map((answer) => ({ text: [JSON.stringify(answer)] })));
	await page.getByRole('button', { name: 'Equation' }).click();
	return page.getByRole('dialog', { name: 'Handwriting to equation' });
}

test('handwritten math is read, checked, and put on the page', async ({ app, claude }) => {
	const { page } = app;
	const dialog = await readInk(
		app,
		claude,
		{ equations: ['z^2 = 4'], unsure: 'z could be 2' },
		{ equations: ['x^2 = 4', 'x = \\pm 2'], unsure: '' }
	);
	await expect(dialog.getByAltText('Your handwriting')).toBeVisible();
	await expect(dialog).toContainText('z could be 2');
	await dialog.getByRole('button', { name: 'smarter model' }).click();
	await expect(dialog.getByRole('group', { name: 'Result' }).locator('.katex-display')).toHaveCount(2);
	expect(claude.requests.map((r) => r.model)).toEqual(['claude-haiku-5-5', 'claude-sonnet-5-6']);
	expect(claude.requests[0].messages[0].content[0].type).toBe('image');

	// LaTeX with a mistake in it can't be used.
	const field = dialog.getByRole('textbox');
	await field.fill('\\frac{1');
	await expect(dialog.getByRole('button', { name: 'Add below' })).toBeDisabled();
	await field.fill('x^2 = 9');
	await dialog.getByRole('button', { name: 'Replace handwriting' }).click();
	await expect(page.locator('[data-object] .equation')).toHaveAttribute('aria-label', 'x^2 = 9');
	await expect.poll(() => app.inkIn(290, 290, 8, 60)).toBe(0);
	await page.keyboard.press('Control+z');
	await expect(page.locator('[data-object]')).toHaveCount(0);
	await expect.poll(() => app.inkIn(290, 290, 130, 60)).toBeGreaterThan(100);
});

test('keys pressed in a window leave what is selected behind it alone', async ({ app, claude }) => {
	const { page } = app;
	const dialog = await readInk(app, claude, { equations: ['x^2 = 4'], unsure: '' });
	const use = dialog.getByRole('button', { name: 'Add below' });
	await expect(use).toBeEnabled();
	await use.focus();
	await page.keyboard.press('Delete');
	await page.keyboard.press('Control+n');
	expect(await app.inkIn(290, 290, 130, 60)).toBeGreaterThan(100);
	await page.keyboard.press('Escape');
	await expect(dialog).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Equation' })).toBeVisible();
});
