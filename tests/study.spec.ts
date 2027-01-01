import { expect, test, type App } from './app.ts';

const questions = [
	{ question: 'What makes most ATP?', choices: ['Glycolysis', 'The electron transport chain', 'Osmosis', 'Light'], answer: 'The electron transport chain', why: 'It uses the proton gradient.', source: '' },
	{ question: 'Why do cells need ATP?', choices: [], answer: 'To power work such as transport.', why: 'ATP carries energy.', source: '' }
];

/** Puts a card on the page that is open, as the Claude app could. */
async function addCard(app: App, front: string, back: string): Promise<void> {
	const tree = await app.call<{ page: { id: string }[] }>('tree_load');
	await app.call('node_create', { table: 'card', fields: { page_id: tree.page[0]!.id, front, back } });
}

test.describe('with the sidebar', () => {
	test.use({ rail: true });
	test('a quiz is written, taken, and turned into cards that the dashboard counts', async ({ app, claude }) => {
		const { page } = app;
		await page.mouse.click(600, 300);
		await page.keyboard.type('Respiration makes ATP');
		await page.keyboard.press('Escape');
		await page.getByRole('button', { name: 'Flashcards' }).click();
		await page.getByRole('button', { name: 'Quizzes', exact: true }).click();
		await page.getByRole('button', { name: 'Make a quiz on this page' }).click();
		claude.replies.push({ text: [JSON.stringify({ title: 'Respiration', questions })] });
		await page.getByLabel('Claude API key').fill('sk-good');
		await page.getByRole('button', { name: 'Save key' }).click();
		await page.getByRole('button', { name: /^Respiration/ }).click();

		const quiz = page.getByRole('dialog', { name: 'Quiz: Respiration' });
		await quiz.getByRole('button', { name: 'Glycolysis' }).click();
		await expect(quiz.getByLabel('Your answer, wrong')).toBeVisible();
		await expect(quiz.getByLabel('Right answer')).toBeVisible();
		await expect(quiz.getByRole('status')).toContainText('proton gradient');
		await page.keyboard.press('Enter');
		await expect(quiz.getByRole('textbox')).toBeFocused();
		await page.keyboard.type('Energy for work');
		await page.keyboard.press('Enter');
		await expect(quiz.getByRole('status')).toContainText('To power work');
		await quiz.getByRole('button', { name: 'I had it' }).click();
		await expect(quiz).toContainText('1 of 2 right');
		await quiz.getByRole('button', { name: 'Make it a flashcard' }).click();
		await quiz.getByRole('button', { name: 'Done' }).click();
		await expect(page.getByRole('button', { name: /^Respiration/ })).toContainText('1 of 2 right');

		await page.getByRole('button', { name: /^Study/ }).click();
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('1 card to study today');
		await expect(page.getByRole('cell', { name: /^2 answers today/ })).toBeVisible();
		await page.getByRole('button', { name: 'Study My notebook' }).click();
		await expect(page.getByRole('button', { name: 'Show answer' })).toBeVisible();
		await page.keyboard.press('Space');
		await page.keyboard.press('4');
		await expect(page.getByText('That’s all for today')).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Nothing left for today');
		await expect(page.getByRole('main')).toContainText('1 day in a row');
		await page.getByRole('treeitem').getByText('Untitled page').click();
		await expect(page.locator('[data-object]')).toContainText('Respiration makes ATP');
	});

	test('without flashcards, the study page shows how to make some and nothing else', async ({ app }) => {
		const { page } = app;
		await page.getByLabel('Page title').fill('Osmosis');
		await page.keyboard.press('Enter');
		await page.getByRole('button', { name: /^Study/ }).click();
		const main = page.getByRole('main');
		await expect(main.getByRole('heading')).toHaveText(['No flashcards yet']);
		await expect(main.getByRole('table')).toHaveCount(0);
		await main.getByRole('button', { name: 'Make flashcards from “Osmosis”' }).click();
		await expect(page.getByLabel('Page title')).toHaveValue('Osmosis');
		await expect(page.getByRole('complementary', { name: 'Flashcards' })).toBeVisible();
	});

	test('today’s cards lie on a pile that can be picked up', async ({ app }) => {
		const { page } = app;
		await addCard(app, 'What does $\\frac{d}{dx} \\sin x$ equal?', '$\\cos x$');
		await page.getByRole('button', { name: /^Study/ }).click();
		const top = page.getByText('What does').locator('xpath=ancestor::*[contains(@class, "card")]');
		await expect(top.locator('.katex')).toHaveCount(1);
		await expect(top).toContainText('Untitled page');
		await top.click();
		await expect(page.getByRole('dialog', { name: 'Study flashcards' })).toContainText('What does');
		await page.keyboard.press('Space');
		await page.keyboard.press('4');
		await page.keyboard.press('Escape');
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Nothing left for today');
		await expect(page.getByText('What does')).toHaveCount(0);
		await expect(page.getByRole('main')).toContainText(/1 card will be due /);
	});

	test('the dashboard follows a notebook that gets a new color or name', async ({ app }) => {
		const { page } = app;
		await addCard(app, 'One', 'Eins');
		await page.getByRole('button', { name: /^Study/ }).click();
		const row = page.getByRole('main').getByRole('row', { name: /My notebook/ });
		await expect(row.locator('i')).toHaveAttribute('style', /--tab-blue/);

		const notebook = page.getByRole('treeitem', { name: 'My notebook' });
		await notebook.click({ button: 'right' });
		await page.getByLabel('Color rose').click();
		await expect(row.locator('i')).toHaveAttribute('style', /--tab-rose/);

		await notebook.click({ button: 'right' });
		await page.getByRole('menuitem', { name: 'Rename' }).click();
		await page.keyboard.type('Biology');
		await page.keyboard.press('Enter');
		await expect(page.getByRole('main').getByRole('cell', { name: 'Biology', exact: true })).toBeVisible();
	});
});
