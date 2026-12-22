import { expect, test } from 'vitest';
import { cropOf, dragCrop, fullRect } from './crop.ts';

const full = { x: 100, y: 50, w: 400, h: 200 };

test('a crop can be undone from the visible part alone, even after a resize', () => {
	const keep = { x: 200, y: 100, w: 200, h: 50 };
	const crop = cropOf(full, keep);
	expect(crop).toEqual({ x: 0.25, y: 0.25, w: 0.5, h: 0.25 });
	expect(fullRect({ ...keep, crop })).toEqual(full);
	expect(fullRect({ x: 0, y: 0, w: 400, h: 100, crop })).toEqual({ x: -200, y: -100, w: 800, h: 400 });
	expect(cropOf(full, full)).toBeNull();
});

test('handles stop at the picture and never turn the crop inside out', () => {
	expect(dragCrop(full, full, [-1, -1], { x: 40, y: 20 }, 10)).toEqual({ x: 140, y: 70, w: 360, h: 180 });
	expect(dragCrop(full, full, [1, 0], { x: 999, y: 999 }, 10)).toEqual(full);
	expect(dragCrop(full, full, [1, 0], { x: -999, y: 0 }, 10)).toEqual({ ...full, w: 10 });
	const keep = { x: 200, y: 100, w: 100, h: 50 };
	expect(dragCrop(full, keep, [0, 0], { x: 999, y: -999 }, 10)).toEqual({ x: 400, y: 50, w: 100, h: 50 });
});
