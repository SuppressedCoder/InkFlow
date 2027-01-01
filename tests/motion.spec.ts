import { expect, test } from './app.ts';

/** The other tests ask for no motion, so that nothing they measure is still moving. */
test.use({ contextOptions: { reducedMotion: 'no-preference' }, rail: true });

const widthOf = (selector: string) => (document.querySelector(selector) as HTMLElement).offsetWidth;

test('panels slide over a page that is laid out once, and only when none was open', async ({ app }) => {
	const { page } = app;
	const nav = page.getByRole('navigation', { name: 'Notebooks' });
	const narrow = await page.evaluate(widthOf, 'main');
	const wide = narrow + (await page.evaluate(widthOf, 'nav'));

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
	const drawer = page.getByRole('complementary');
	await expect(drawer).toHaveCSS('translate', 'none');
	await expect.poll(() => drawer.evaluate((el) => el.getAnimations().length)).toBe(0);
	// Changing to another window changes only what is in the drawer, in one go.
	const seen = await page.evaluate(async () => {
		const frames = new Set<string>();
		document.querySelector<HTMLElement>('[aria-label="Quizzes"]')!.click();
		const end = performance.now() + 400;
		while (performance.now() < end) {
			await new Promise(requestAnimationFrame);
			const drawer = document.querySelector<HTMLElement>('.drawer')!;
			const box = drawer.getBoundingClientRect();
			frames.add(`${box.x} ${box.width} ${drawer.getAnimations().length} ${getComputedStyle(drawer).visibility}`);
		}
		return [...frames];
	});
	expect(seen).toEqual([expect.stringMatching(/ 0 visible$/)]);
	await expect(page.getByRole('complementary', { name: 'Quizzes' })).toBeVisible();
	await page.getByRole('button', { name: 'Close Quizzes' }).click();
	await expect(page.getByRole('complementary')).toHaveCount(0);
	expect(await page.evaluate(() => [document.documentElement.scrollLeft, document.body.scrollLeft])).toEqual([0, 0]);
});

test('a page stays until the next one is drawn, so nothing empty shows between them', async ({ app }) => {
	const { page } = app;
	const { x, y } = await app.view();
	for (const title of ['One', 'Two']) {
		await app.newPage(title);
		await page.keyboard.press('b');
		await app.pen([[x + 300, y + 300], [x + 400, y + 310], [x + 500, y + 300]]);
	}
	/** Everything that was on screen from a click in the sidebar until the next page was there. */
	const flip = (name: string) =>
		page.evaluate(async (name) => {
			const look = () => {
				const title = document.querySelector<HTMLInputElement>('[aria-label="Page title"]');
				if (!title) return document.querySelector('main h1') ? 'Study' : 'nothing';
				const ink = document.querySelector<HTMLCanvasElement>('.page > canvas')!;
				const all = ink.getContext('2d')!.getImageData(0, 0, ink.width, ink.height).data;
				const drawn = all.some((value, i) => i % 4 === 3 && value > 40);
				const faint = getComputedStyle(title.closest('.world')!).opacity !== '1';
				return `${title.value}${drawn ? ', drawn' : ''}${faint ? ', faint' : ''}`;
			};
			const seen = new Set<string>();
			const row = [...document.querySelectorAll<HTMLElement>('nav button')].find((b) => b.textContent.trim() === name)!;
			row.click();
			for (const end = performance.now() + 500; performance.now() < end; seen.add(look())) {
				// After a frame was painted, and not before.
				await new Promise(requestAnimationFrame);
				await new Promise((done) => setTimeout(done));
			}
			return [...seen];
		}, name);

	for (const [from, to, name] of [
		['Two, drawn', 'One, drawn', 'One'],
		['One, drawn', 'Study', 'Study'],
		['Study', 'Two, drawn', 'Two']
	] as const) {
		const seen = await flip(name);
		expect(seen.filter((look) => look !== from), name).toEqual([to]);
	}
});

test('the page glides to another zoom, and steps that follow quickly add up', async ({ app }) => {
	const { page } = app;
	const scale = () => new DOMMatrix(getComputedStyle(document.querySelector('.world')!).transform).a;
	const zooms = (...keys: string[]) =>
		page.evaluate(async (keys) => {
			const scale = () => new DOMMatrix(getComputedStyle(document.querySelector('.world')!).transform).a;
			for (const key of keys) {
				document.body.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true }));
			}
			const seen = new Set<number>();
			for (const end = performance.now() + 500; performance.now() < end; seen.add(scale())) {
				await new Promise(requestAnimationFrame);
			}
			return [...seen];
		}, keys);

	const larger = await zooms('=', '=');
	expect(larger.length).toBeGreaterThan(2);
	expect(larger.at(-1)).toBeCloseTo(1.25 ** 2);
	expect((await zooms('1')).at(-1)).toBe(1);

	const { x, y } = await app.view();
	await page.keyboard.press('z');
	await page.mouse.click(x + 400, y + 300);
	await page.mouse.click(x + 400, y + 300);
	await expect.poll(() => page.evaluate(scale)).toBe(2);
});

test('a step of the mouse wheel glides, and a trackpad moves the page at once', async ({ app }) => {
	/** Turns the wheel twice and gives where the page was after each frame, in pixels from the start. */
	const turn = (step: { deltaY: number; deltaMode?: number }) =>
		app.page.evaluate(async (step) => {
			const page = document.querySelector('[role="application"]')!;
			const top = () => page.querySelector('.world')!.getBoundingClientRect().y;
			const start = top();
			const turn = () => page.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ...step }));
			turn();
			const ways: number[] = [];
			for (let i = 0; i < 30; i++) {
				await new Promise(requestAnimationFrame);
				ways.push(start - top());
				if (i === 1) turn();
			}
			return ways;
		}, step);
	const wheel = await turn({ deltaY: 4, deltaMode: 1 });
	expect(wheel.filter((way) => way > 0 && way < 192).length).toBeGreaterThan(4);
	expect(wheel).toEqual(wheel.toSorted((a, b) => a - b));
	expect(wheel.at(-1)).toBeCloseTo(192);
	const trackpad = await turn({ deltaY: 30 });
	expect(new Set(trackpad.map(Math.round)).difference(new Set([0, 30, 60])).size).toBe(0);
	expect(trackpad.at(-1)).toBeCloseTo(60);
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

test('the window fades to its other colors, also when they change back at once', async ({ app }) => {
	const { page } = app;
	const root = page.locator('html');
	const fading = () => document.getAnimations().some((a) => (a.effect as KeyframeEffect).pseudoElement?.startsWith('::view-transition'));
	await page.getByRole('button', { name: 'Switch to dark' }).click();
	await expect.poll(() => page.evaluate(fading)).toBe(true);
	await expect(root).toHaveAttribute('data-theme', 'dark');
	await expect.poll(() => page.evaluate(fading)).toBe(false);
	await page.evaluate(async () => {
		const flip = () => document.querySelector<HTMLElement>('nav [aria-label^="Switch to"]')!.click();
		flip();
		await new Promise(requestAnimationFrame);
		flip();
		await new Promise(requestAnimationFrame);
		flip();
	});
	await expect(root).toHaveAttribute('data-theme', 'light');
});

test('the card on top of the pile becomes the one that is studied', async ({ app }) => {
	const { page } = app;
	await app.addCard('One', 'Eins');
	await page.getByRole('button', { name: /^Study/ }).click();
	await expect(page.locator('.pile .top')).toBeVisible();
	const moving = await page.evaluate(async () => {
		[...document.querySelectorAll('button')].find((b) => b.textContent === 'Start studying')!.click();
		const end = performance.now() + 1500;
		while (performance.now() < end) {
			await new Promise(requestAnimationFrame);
			const names = document.getAnimations().map((a) => (a.effect as KeyframeEffect).pseudoElement ?? '');
			const card = names.find((name) => /^::view-transition-group\(card-/.test(name));
			if (card) return card;
		}
		return null;
	});
	expect(moving).not.toBeNull();
	await expect(page.getByRole('dialog', { name: 'Study flashcards' })).toContainText('One');
	await page.getByRole('button', { name: 'Show answer' }).click();
	await expect(page.getByRole('dialog', { name: 'Study flashcards' })).toContainText('Eins');
});

test('a toolbar that goes back above the page comes from where it was', async ({ app }) => {
	const { page } = app;
	const tools = page.getByRole('toolbar', { name: 'Tools' });
	const row = (await tools.boundingBox())!;
	const handle = page.getByRole('button', { name: 'Move the toolbar' });
	const from = (await handle.boundingBox())!;
	await app.drag([[from.x + 9, from.y + 20], [from.x + 40, from.y + 380]]);
	expect((await tools.boundingBox())!.y).toBeGreaterThan(row.y + 200);
	const moved = handle.evaluate(async (handle) => {
		const tools = handle.closest<HTMLElement>('[role="toolbar"]')!;
		handle.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
		await new Promise(requestAnimationFrame);
		return tools.getAnimations().length;
	});
	expect(await moved).toBe(1);
	await expect.poll(() => tools.boundingBox()).toEqual(row);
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

test('a dialog opened again before the browser reports that it closed stays open', async ({ app }) => {
	const { page } = app;
	const settings = page.getByRole('dialog', { name: 'Settings' });
	await page.keyboard.press('Control+k');
	await expect(settings).toBeVisible();
	const order = await page.evaluate(async () => {
		const dialog = document.querySelector('dialog')!;
		const order: string[] = [];
		const reported = new Promise((resolve) => dialog.addEventListener('close', resolve, { once: true }));
		void reported.then(() => order.push('reported'));
		dialog.querySelector<HTMLElement>('[aria-label="Close"]')!.click();
		// The app closes the dialog in a microtask, and the browser reports it in a later task.
		for (let i = 0; i < 50 && dialog.open; i++) await Promise.resolve();
		const press = { key: 'k', ctrlKey: true, bubbles: true, cancelable: true };
		document.body.dispatchEvent(new KeyboardEvent('keydown', press));
		for (let i = 0; i < 50 && !dialog.open; i++) await Promise.resolve();
		order.push(dialog.open ? 'open again' : 'still closed');
		await reported;
		return order;
	});
	expect(order).toEqual(['open again', 'reported']);
	await page.waitForTimeout(300);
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

test('nothing in the sidebar overlaps while notebooks and sections open and close', async ({ app }) => {
	const { page } = app;
	for (const title of ['One', 'Two', 'Three']) await app.newPage(title);
	await page.getByRole('button', { name: 'New notebook' }).click();
	const field = page.getByLabel('Name', { exact: true });
	await expect(field).toBeFocused();
	await field.fill('Second');
	await field.press('Enter');
	await expect(page.locator('[data-row] .name').last()).toHaveText('Notes');
	await page.waitForTimeout(400);

	/** Clicks the row with this number and gives the most that two lines share, in pixels, and how many heights the list had. */
	const press = (index: number) =>
		page.evaluate(async (index) => {
			const list = document.querySelector('[role="tree"]')!;
			const heights = new Set<number>();
			let overlap = 0;
			list.querySelectorAll<HTMLElement>('[data-row] > .main')[index]!.click();
			const end = performance.now() + 500;
			while (performance.now() < end) {
				await new Promise(requestAnimationFrame);
				const boxes = [...list.children].map((el) => el.getBoundingClientRect()).filter((box) => box.height > 0);
				boxes.sort((a, b) => a.top - b.top || a.bottom - b.bottom);
				for (const [i, box] of boxes.entries()) {
					if (i) overlap = Math.max(overlap, boxes[i - 1]!.bottom - box.top);
				}
				heights.add(Math.round(boxes.at(-1)!.bottom));
			}
			return { overlap: Math.round(overlap), moved: heights.size > 3 };
		}, index);

	const still = { overlap: 0, moved: true };
	// My notebook, its section with its pages, then Second with a section of its own.
	expect(await press(0), 'closing a notebook').toEqual(still);
	expect(await press(0), 'opening a notebook').toEqual(still);
	expect(await press(7), 'opening the section below, which closes the one above').toEqual(still);
	expect(await press(1), 'opening the section above').toEqual(still);

	// Changing one's mind halfway.
	await page.locator('[data-row] > .main').first().click();
	// Long enough to have moved a good way, however fast the computer is.
	await page.waitForTimeout(110);
	expect(await press(0), 'opening again while closing').toEqual(still);
	await expect(page.getByRole('treeitem').first()).toHaveAttribute('aria-expanded', 'true');
});

test('rows that change places glide there', async ({ app }) => {
	const { page } = app;
	for (const title of ['One', 'Two']) await app.newPage(title);
	const box = async (name: string) => (await page.getByRole('treeitem', { name }).boundingBox())!;
	await page.waitForTimeout(400);
	const [one, two] = [await box('One'), await box('Two')];
	await page.mouse.move(two.x + 60, two.y + two.height / 2);
	await page.mouse.down();
	await page.mouse.move(one.x + 60, one.y + 3, { steps: 6 });
	const glided = page.evaluate(async () => {
		const seen = new Set<string>();
		const end = performance.now() + 600;
		while (performance.now() < end) {
			await new Promise(requestAnimationFrame);
			for (const el of document.querySelectorAll<HTMLElement>('[data-row]')) {
				if (el.getAnimations().length) seen.add(el.querySelector('.name')!.textContent);
			}
		}
		return [...seen].sort();
	});
	await page.mouse.up();
	expect(await glided).toEqual(['One', 'Two']);
	expect((await box('Two')).y).toBe(one.y);
});
