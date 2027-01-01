import type { PageController } from '#lib/canvas/controller.svelte.ts';
import type { Rect } from '#lib/canvas/geometry.ts';
import { findInPdf } from './in-pdf.ts';
import { findInText, type Places } from './in-text.ts';

/**
 * Goes to something that a search found, to the words that were searched for, and marks them.
 * Where the words can't be found again, as in an equation, all of it is pointed out.
 */
export async function showFound(controller: PageController, id: string, query: string): Promise<void> {
	const object = controller.scene.get(id);
	if (!object) return;
	let places: Places | null = null;
	let onPage = (box: Rect): Rect => box;
	if (object.t === 'text') {
		const box = controller.textBox(id);
		places = box && findInText(box, query);
		onPage = ({ x, y, w, h }) => ({ x: object.x + x, y: object.y + y, w, h });
	} else if (object.t === 'pdf') {
		// Reading the file takes a moment, in which its page can be seen already.
		controller.reveal(id);
		places = await findInPdf(object.asset, object.page, query).catch((e) => {
			console.error(e);
			return null;
		});
		onPage = ({ x, y, w, h }) => ({
			x: object.x + x * object.w,
			y: object.y + y * object.h,
			w: w * object.w,
			h: h * object.h
		});
	}
	if (!places) return controller.reveal(id, { mark: true });
	controller.found = { id, boxes: places.boxes.map(onPage) };
	controller.reveal(id, { at: onPage(places.best) });
}
