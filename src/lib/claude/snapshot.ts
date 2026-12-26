import { viewRect } from '#lib/canvas/camera.ts';
import type { PageController } from '#lib/canvas/controller.svelte.ts';
import { WHOLE } from '#lib/canvas/crop.ts';
import { intersects, type Rect } from '#lib/canvas/geometry.ts';

/** Longest side of the picture. Claude shrinks anything larger. */
const MAX_SIDE = 1500;

const elementOf = (id: string) =>
	document.querySelector<HTMLElement>(`[data-object="${CSS.escape(id)}"]`);

/**
 * A JPEG of part of the page in base64, always on white with dark ink. Returns null when
 * the area holds only typed text, which Claude gets as text anyway.
 */
export function snapshot(controller: PageController, area: Rect): string | null {
	const { scene, camera } = controller;
	const placed = scene.placedIn(area);
	const plain = placed.every((p) => p.object.t === 'text' || p.object.t === 'question') && scene.isEmpty(area);
	if (plain || area.w <= 0 || area.h <= 0) return null;

	const k = Math.min(2, MAX_SIDE / Math.max(area.w, area.h));
	const canvas = document.createElement('canvas');
	canvas.width = Math.ceil(area.w * k);
	canvas.height = Math.ceil(area.h * k);
	const context = canvas.getContext('2d')!;
	context.fillStyle = '#fff';
	context.fillRect(0, 0, canvas.width, canvas.height);
	context.setTransform(k, 0, 0, k, -area.x * k, -area.y * k);

	const origin = controller.screenRect;
	const toPageX = (x: number) => (x - origin.x) / camera.z + camera.x;
	const toPageY = (y: number) => (y - origin.y) / camera.z + camera.y;
	for (const { id, object, box } of placed) {
		const element = elementOf(id);
		if (!element) continue;
		if (object.t === 'text' || object.t === 'question') {
			context.fillStyle = '#1c2230';
			context.textBaseline = 'middle';
			context.strokeStyle = '#a4a7af';
			for (const cell of element.querySelectorAll('td, th')) {
				const { x, y, width, height } = cell.getBoundingClientRect();
				context.strokeRect(toPageX(x), toPageY(y), width / camera.z, height / camera.z);
			}
			for (const { text, rect, font } of textRuns(element)) {
				context.font = font;
				context.fillText(text, toPageX(rect.x), toPageY(rect.y + rect.height / 2), rect.width / camera.z + 2);
			}
			for (const { path, rect, view } of mathShapes(element)) {
				const [x, y, w, h] = [toPageX(rect.x), toPageY(rect.y), rect.width / camera.z, rect.height / camera.z];
				context.save();
				context.beginPath();
				context.rect(x, y, w, h);
				context.clip();
				context.translate(x, y);
				const scale = view ? Math.max(w / view.w, h / view.h) : 1;
				context.scale(scale, scale);
				context.fill(path ?? new Path2D(`M0 0h${w}v${h}h${-w}z`));
				context.restore();
			}
		} else {
			const picture = element.querySelector<HTMLCanvasElement | HTMLImageElement>('canvas, img');
			if (!picture) continue;
			const { x, y, w, h } = (object.t === 'image' && object.crop) || WHOLE;
			const isImage = picture instanceof HTMLImageElement;
			const width = isImage ? picture.naturalWidth : picture.width;
			const height = isImage ? picture.naturalHeight : picture.height;
			// A picture that could not be loaded can't be drawn, and must not stop the question.
			if (!width || !height) continue;
			const part = [x * width, y * height, w * width, h * height] as const;
			context.drawImage(picture, ...part, box.x, box.y, box.w, box.h);
		}
	}
	const { dark } = scene;
	scene.dark = false;
	scene.paint(context, area);
	scene.dark = dark;
	return canvas.toDataURL('image/jpeg', 0.85).split(',')[1]!;
}

/** The parts of typeset math that are not letters: fraction bars, roots, and tall brackets. */
function* mathShapes(
	root: HTMLElement
): Generator<{ rect: DOMRect; path?: Path2D; view?: { w: number; h: number } }> {
	for (const bar of root.querySelectorAll('.katex :is(.frac-line, .overline-line, .underline-line)')) {
		yield { rect: bar.getBoundingClientRect() };
	}
	for (const svg of root.querySelectorAll<SVGSVGElement>('.katex svg')) {
		const { width: w, height: h } = svg.viewBox.baseVal;
		// A root sign is drawn far wider than it is shown.
		const shown = svg.closest('.hide-tail')?.getBoundingClientRect() ?? svg.getBoundingClientRect();
		for (const path of svg.querySelectorAll('path')) {
			yield { rect: shown, path: new Path2D(path.getAttribute('d')!), view: { w, h } };
		}
	}
}

/** Visible text split where lines wrap, with each piece's place on screen. */
function* textRuns(root: HTMLElement): Generator<{ text: string; rect: DOMRect; font: string }> {
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
	const range = document.createRange();
	for (let node = walker.nextNode(); node; node = walker.nextNode()) {
		const text = node.textContent ?? '';
		const { font } = getComputedStyle(node.parentElement!);
		let start = 0;
		let rect: DOMRect | null = null;
		for (const word of text.matchAll(/\S+\s*/g)) {
			range.setStart(node, start);
			range.setEnd(node, word.index + word[0].trimEnd().length);
			if (rect && range.getClientRects().length > 1) {
				yield { text: text.slice(start, word.index).trimEnd(), rect, font };
				start = word.index;
				range.setStart(node, start);
			}
			rect = range.getBoundingClientRect();
		}
		if (rect) yield { text: text.slice(start).trimEnd(), rect, font };
	}
}

export function viewArea(controller: PageController): Rect {
	return viewRect(controller.camera, controller.width, controller.height);
}

/** Everything with text on the page in reading order, top to bottom. */
export async function pageItems(
	controller: PageController,
	fileName: (hash: string) => Promise<string>
): Promise<{ id: string; label: string; visible: boolean }[]> {
	const view = viewArea(controller);
	const found = [];
	for (const [id, object] of controller.scene.all()) {
		if (object.t !== 'text' && object.t !== 'pdf' && object.t !== 'question') continue;
		const label =
			object.t === 'text'
				? 'Note'
				: object.t === 'question'
					? `Practice question ${object.number}`
					: `Page ${object.page + 1} of ${await fileName(object.asset)}`;
		const visible = intersects(controller.scene.bounds(id)!, view);
		found.push({ id, label, visible, x: object.x, y: object.y });
	}
	found.sort((a, b) => a.y - b.y || a.x - b.x);
	return found.map(({ id, label, visible }) => ({ id, label, visible }));
}
