import { expect, test } from 'vitest';
import { placeBar, type BarView } from './bar.ts';

const view: BarView = {
	clear: 1000,
	height: 800,
	covered: { top: 12, bottom: 24 },
	titleBox: { x: 72, y: 32, w: 250, h: 58 }
};
const bar = { w: 300, h: 50 };

test('a bar stands above what it is for', () => {
	expect(placeBar(view, { x: 100, y: 300, w: 400, h: 200 }, bar)).toEqual({ x: 100, y: 238 });
	expect(placeBar(view, { x: 100, y: 300, w: 400, h: 200 }, bar, { centered: true })).toEqual({ x: 150, y: 238 });
});

test('it stays in sight, and goes below where there is no room above', () => {
	expect(placeBar(view, { x: 900, y: 300, w: 80, h: 80 }, bar).x).toBe(692);
	expect(placeBar(view, { x: -50, y: 300, w: 80, h: 80 }, bar).x).toBe(8);
	expect(placeBar(view, { x: 400, y: 40, w: 300, h: 100 }, bar).y).toBe(154);
});

test('it stands beside what is taller than the view', () => {
	const scrolled = { ...view, titleBox: { ...view.titleBox, y: -188 } };
	const long = { x: 72, y: -100, w: 500, h: 1200 };
	expect(placeBar(scrolled, long, bar)).toEqual({ x: 588, y: 12 });
	expect(placeBar(scrolled, { ...long, x: 420 }, bar)).toEqual({ x: 104, y: 12 });
	// Nothing but a place on top of it is left here.
	expect(placeBar(scrolled, { ...long, w: 800 }, bar)).toEqual({ x: 72, y: 12 });
	// Nor is there room where the title is.
	expect(placeBar(view, { ...long, x: 420 }, bar).x).toBe(420);
});

test('it steps aside for the title', () => {
	const first = { x: 72, y: 120, w: 640, h: 300 };
	expect(placeBar(view, first, bar)).toEqual({ x: 338, y: 58 });
	// Next to a long title there is no room, so it goes below the text.
	const titleBox = { ...view.titleBox, w: 700 };
	expect(placeBar({ ...view, titleBox }, first, bar)).toEqual({ x: 72, y: 434 });
	// Text that goes on past the end of the view has no room there either.
	expect(placeBar({ ...view, titleBox }, { ...first, h: 900 }, bar)).toEqual({ x: 72, y: 58 });
});
