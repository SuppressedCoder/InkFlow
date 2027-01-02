import { expect, test } from './app.ts';

/** Writing with quick loops, a sharp corner, and lines over each other. */
const WRITING = Array.from({ length: 260 }, (_, i): [number, number] => {
	if (i < 120) return [250 + i * 2.5 + 26 * Math.cos(i / 4), 300 + 40 * Math.sin(i / 4)];
	const back = (i - 120) % 40;
	return [560 + (back < 20 ? back * 9 : (40 - back) * 9), 250 + (i - 120) * 0.9];
});

for (const [name, key, pointerType] of [
	['pen', 'b', 'pen'], ['pencil', 'n', 'pen'], ['highlighter', 'Shift+B', 'pen'], ['pen of a mouse', 'b', 'mouse']
] as const) {
	test(`a line looks the same while it is written and after: ${name}`, async ({ app }) => {
		const { page } = app;
		await page.keyboard.press(key);
		const cdp = await page.context().newCDPSession(page);
		const send = (type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', [x, y]: [number, number], i: number) =>
			cdp.send('Input.dispatchMouseEvent', {
				type, x, y, pointerType, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1,
				force: 0.5 + 0.3 * Math.sin(i / 9)
			});
		/** The strength of the color at every pixel of one of the canvases: finished ink is the first, wet ink the last. */
		const look = (canvas: number) =>
			page.evaluate((n) => {
				const all = document.querySelectorAll<HTMLCanvasElement>('.page > canvas');
				const canvas = all[n]!;
				const top = canvas.getBoundingClientRect();
				const { data } = canvas.getContext('2d')!.getImageData(200 - top.x, 220 - top.y, 600, 220);
				return [...data.filter((_, i) => i % 4 === 3)];
			}, canvas);
		await send('mousePressed', WRITING[0]!, 0);
		for (const [i, point] of WRITING.entries()) await send('mouseMoved', point, i);
		// Once the pen rests, nothing of the line is guessed any more.
		await page.waitForTimeout(80);
		const wet = await look(2);
		await send('mouseReleased', WRITING.at(-1)!, 0);
		const dry = await look(0);
		const inked = dry.filter((a) => a > 60).length;
		const different = dry.filter((a, i) => Math.abs(a - wet[i]!) > 60).length;
		expect(inked).toBeGreaterThan(1500);
		expect(different / inked).toBeLessThan(0.02);
		expect((await look(2)).every((a) => a === 0)).toBe(true);
	});
}

test('a fast curve is round from the moment it is drawn', async ({ app }) => {
	const { page } = app;
	await page.keyboard.press('b');
	/** How far the line strays from the circle that the pen draws, in pixels, at its worst. */
	const strays = await page.evaluate(async () => {
		const root = document.querySelector<HTMLElement>('.page')!;
		root.setPointerCapture = () => {};
		const canvas = document.querySelectorAll<HTMLCanvasElement>('.page > canvas')[2]!;
		const { x: left, y: top } = canvas.getBoundingClientRect();
		const scale = canvas.width / canvas.getBoundingClientRect().width;
		const [x, y, r] = [500, 400, 90];
		const fire = (type: string, ms: number) => {
			const e = new PointerEvent(type, {
				bubbles: true, pointerId: 9, pointerType: 'pen', pressure: 0.5, button: type === 'pointerdown' ? 0 : -1,
				buttons: 1, clientX: x + r * Math.cos(ms / 50), clientY: y + r * Math.sin(ms / 50)
			});
			// A pen that reports 133 times a second.
			Object.defineProperty(e, 'timeStamp', { value: ms });
			root.dispatchEvent(e);
		};
		const worst: number[] = [];
		fire('pointerdown', 0);
		for (let i = 1; i < 36; i++) {
			fire('pointerrawupdate', i * 7.5);
			fire('pointermove', i * 7.5);
			if (i < 8) continue;
			const { data, width } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
			let most = 0;
			for (let p = 3; p < data.length; p += 4) {
				if (data[p]! < 128) continue;
				const at = (p - 3) / 4;
				const px = (at % width) / scale + left - x;
				const py = Math.floor(at / width) / scale + top - y;
				most = Math.max(most, Math.abs(Math.hypot(px, py) - r));
			}
			worst.push(most);
		}
		return worst;
	});
	expect(strays).toHaveLength(28);
	expect(Math.max(...strays)).toBeGreaterThan(0);
	expect(Math.max(...strays)).toBeLessThan(2.5);
});
