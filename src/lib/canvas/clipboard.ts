import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProsemirrorJSON } from '@tiptap/y-tiptap';
import { textHtml, textSchema } from '#lib/editor/schema.ts';
import { union, type Point, type Rect } from './geometry.ts';
import { plainText, type PageDoc, type PageObject, type TextObject } from './page-doc.ts';
import type { Scene } from './scene.ts';

/** An object in a form that survives the clipboard and can go onto any page. */
export type ObjectCopy =
	| Exclude<PageObject, TextObject>
	| (Omit<TextObject, 'body'> & { content: Record<string, unknown> });

export function copyObjects(scene: Scene, ids: Iterable<string>): ObjectCopy[] {
	return [...ids]
		.map((id) => scene.get(id))
		.filter((o) => !!o)
		.sort((a, b) => a.z - b.z)
		.map((object) => {
			if (object.t !== 'text') return object;
			const { body, ...rest } = object;
			return { ...rest, content: yXmlFragmentToProsemirrorJSON(body) };
		});
}

export function pasteObject(page: PageDoc, copy: ObjectCopy, offset: Point): string {
	if (copy.t !== 'text') {
		return page.add({ ...copy, z: page.nextZ(), x: copy.x + offset.x, y: copy.y + offset.y });
	}
	const id = page.addText(copy.x + offset.x, copy.y + offset.y, copy.w);
	const created = page.get(id);
	if (created?.t === 'text') prosemirrorJSONToYXmlFragment(textSchema, copy.content, created.body);
	return id;
}

const MARK = 'data-inkflow';
/** Where the copied things were, all together. */
const BOX = 'data-inkflow-box';

export function toClipboard(scene: Scene, ids: Iterable<string>): { html: string; text: string } {
	const list = [...ids];
	const json = JSON.stringify(copyObjects(scene, list), (_, value) =>
		value instanceof Uint8Array ? { bytes: btoa(String.fromCharCode(...value)) } : value
	);
	const text = list
		.map((id) => scene.get(id))
		.map((o) => (o?.t === 'text' ? plainText(o.body) : ''))
		.filter(Boolean)
		.join('\n\n');
	const element = document.createElement('div');
	element.setAttribute(MARK, json);
	const box = union(list.map((id) => scene.bounds(id)).filter((b) => !!b));
	if (box) element.setAttribute(BOX, JSON.stringify(box));
	for (const id of list) {
		const object = scene.get(id);
		if (object?.t === 'text') element.append(textHtml(object.body));
	}
	return { html: element.outerHTML, text };
}

const KINDS = new Set(['ink', 'image', 'pdf', 'text', 'question']);

export function fromClipboard(html: string): { copies: ObjectCopy[]; box: Rect } | null {
	const element = new DOMParser().parseFromString(html, 'text/html').querySelector(`[${MARK}]`);
	const json = element?.getAttribute(MARK);
	if (!json) return null;
	try {
		const copies = (
			JSON.parse(json, (_, value) =>
				value && typeof value === 'object' && typeof value.bytes === 'string'
					? Uint8Array.from(atob(value.bytes), (c) => c.charCodeAt(0))
					: value
			) as ObjectCopy[]
		).filter((c) => KINDS.has(c.t) && Number.isFinite(c.x) && Number.isFinite(c.y));
		const known = JSON.parse(element?.getAttribute(BOX) ?? 'null') as Rect | null;
		const whole = known && [known.x, known.y, known.w, known.h].every(Number.isFinite);
		// Copied by an older InkFlow, only the corners are known.
		const box = whole ? known : union(copies.map((c) => ({ x: c.x, y: c.y, w: 0, h: 0 })));
		return box && copies.length > 0 ? { copies, box } : null;
	} catch {
		return null;
	}
}
