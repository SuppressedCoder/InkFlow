import { expect, test } from './app.ts';

const questions = [
	{ question: 'What makes most ATP?', choices: ['Glycolysis', 'The electron transport chain', 'Osmosis', 'Light'], answer: 'The electron transport chain', why: 'It uses the proton gradient.', source: '' },
	{ question: 'Why do cells need ATP?', choices: [], answer: 'To power work such as transport.', why: 'ATP carries energy.', source: '' }
];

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

	test('a card that is being written is still there after a look at the study page', async ({ app }) => {
		const { page } = app;
		const cards = page.getByRole('complementary', { name: 'Flashcards' });
		await page.getByRole('button', { name: 'Flashcards', exact: true }).click();
		await cards.getByRole('button', { name: 'New card' }).click();
		await page.keyboard.type('Osmosis');
		await page.getByRole('button', { name: /^Study/ }).first().click();
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('No flashcards yet');
		await expect(cards).toHaveCount(0);
		await page.getByRole('treeitem').getByText('Untitled page').click();
		await expect(cards.getByRole('textbox').first()).toHaveValue('Osmosis');
	});

	test('today’s cards lie on a pile that can be picked up', async ({ app }) => {
		const { page } = app;
		await app.addCard('What does $\\frac{d}{dx} \\sin x$ equal?', '$\\cos x$');
		await page.getByRole('button', { name: /^Study/ }).click();
		const top = page.locator('.pile .top');
		await expect(top).toContainText('What does');
		await expect(top.locator('.katex')).toHaveCount(1);
		await expect(top).toContainText('My notebook');
		await top.click();

		// The card itself can be turned. Then only its back is seen, and not its front from behind.
		const stage = page.getByRole('dialog', { name: 'Study flashcards' });
		const front = stage.locator('.front');
		await expect(front).toContainText('What does');
		await front.click();
		await expect(stage.getByRole('button', { name: /^Good/ })).toBeVisible();
		const seen = await stage.locator('.back').screenshot();
		await front.evaluate((el: HTMLElement) => (el.style.visibility = 'hidden'));
		expect(seen.equals(await stage.locator('.back').screenshot())).toBe(true);
		await page.keyboard.press('4');
		await page.keyboard.press('Escape');
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Nothing left for today');
		await expect(top).toHaveCount(0);
		await expect(page.getByRole('main')).toContainText(/1 card will be due /);
	});

	test('flashcards go to the trash with their notebook, and come back with it', async ({ app }) => {
		const { page } = app;
		await app.addCard('One', 'Eins');
		await app.open();
		const study = page.getByRole('button', { name: /^Study/ });
		await expect(study).toHaveText(/Study\s*1/);
		await page.getByRole('treeitem', { name: 'My notebook' }).click({ button: 'right' });
		await page.getByRole('menuitem', { name: 'Move to trash' }).click();
		await expect(study).toHaveText(/Study\s*$/);
		await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
		await expect(study).toHaveText(/Study\s*1/);
	});

	test('the dashboard follows a notebook that gets a new color or name', async ({ app }) => {
		const { page } = app;
		await app.addCard('One', 'Eins');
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
