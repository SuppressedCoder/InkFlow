import DOMPurify from 'dompurify';
import { fromClipboard, toClipboard } from '#lib/canvas/clipboard.ts';
import type { PageController } from '#lib/canvas/controller.svelte.ts';
import type { Point } from '#lib/canvas/geometry.ts';
import { keepMath } from '#lib/math/pasted.ts';

/** What can be pasted onto a page, wherever it came from. */
export interface Clip {
	html: string;
	text: string;
	files: File[];
}

/** What was last copied on a page. The Paste button uses it, as not every browser may read the clipboard. */
let kept: Clip | null = null;
/** False once the person was in another window, where they may have copied something newer. */
let newest = false;
if (typeof window !== 'undefined') window.addEventListener('blur', () => (newest = false));

/** Copies or cuts the selected things. Returns what belongs on the computer's clipboard. */
export function copySelection(controller: PageController, cut: boolean): Clip | null {
	if (controller.selection.size === 0) return null;
	kept = { ...toClipboard(controller.scene, controller.selection), files: [] };
	newest = true;
	if (cut) controller.deleteSelection();
	return kept;
}

/** Copies or cuts from a button, for people without a keyboard at hand. */
export async function pressCopy(controller: PageController, cut: boolean): Promise<void> {
	const clip = copySelection(controller, cut);
	if (!clip) return;
	const blob = (type: string, text: string) => new Blob([text], { type });
	try {
		await navigator.clipboard.write([
			new ClipboardItem({
				'text/html': blob('text/html', clip.html),
				'text/plain': blob('text/plain', clip.text)
			})
		]);
	} catch {
		// Pasting inside InkFlow works without the computer's clipboard.
	}
}

/** What the Paste button puts on the page, or null if there is nothing. */
export async function readClip(): Promise<Clip | null> {
	if (kept && newest) return kept;
	try {
		const clip: Clip = { html: '', text: '', files: [] };
		for (const item of await navigator.clipboard.read()) {
			for (const type of item.types) {
				const blob = await item.getType(type);
				if (type === 'text/html') clip.html = await blob.text();
				else if (type === 'text/plain') clip.text = await blob.text();
				else if (type.startsWith('image/')) clip.files.push(new File([blob], 'Pasted picture', { type }));
			}
		}
		if (clip.html || clip.text || clip.files.length > 0) return clip;
	} catch {
		// Not allowed, or not possible in this browser.
	}
	return kept;
}

/** Whether a text can't take this: it is a picture, or more than text was copied from a page. */
export function isForPage({ html, text, files }: Clip): boolean {
	const copies = fromClipboard(html)?.copies;
	return copies ? copies.some((c) => c.t !== 'text') : files.length > 0 && !text.trim();
}

/** Puts a clip on the page, around `at` or where there is room. Returns false if it holds nothing to add. */
export function pasteClip(
	clip: Clip,
	controller: PageController,
	addFiles: (files: File[]) => void,
	at?: Point
): boolean {
	const text = clip.text.trim();
	const found = fromClipboard(clip.html);
	if (found) {
		const { copies, box } = found;
		const to = at ? { x: at.x - box.w / 2, y: at.y - box.h / 2 } : controller.placeFor(box);
		controller.insertCopies(copies, { x: to.x - box.x, y: to.y - box.y });
		if (!at) controller.bringIntoSight({ ...box, ...to });
	}
	// Office apps put a picture of copied text next to the text, which is worth more.
	else if (clip.files.length > 0 && !text) addFiles(clip.files);
	else if (!text) return false;
	else pasteText(clip.html, text, controller, at);
	return true;
}

function pasteText(html: string, text: string, controller: PageController, at?: Point): void {
	const holder = document.createElement('div');
	holder.innerHTML = DOMPurify.sanitize(keepMath(html));
	const cells = holder.querySelectorAll('table :is(td, th)').length;
	// One copied cell is only its text.
	if (!holder.textContent?.trim() || cells === 1) controller.insertText(text, at);
	else controller.insertHtml(holder.innerHTML, cells > 1 || text.length <= 60 ? null : 560, at);
}
